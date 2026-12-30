use crate::{
    error::{Result, VpkError},
    types::*,
};
use chrono::{DateTime, Utc};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::File;
use std::hash::Hasher;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use twox_hash::XxHash64;

const VPK_SIGNATURE: u32 = 0x55aa1234;
const HASH_CHUNK_SIZE: usize = 1024 * 1024;
/// Game and mod directories stay under 128 bytes per extension, path, or filename.
const MAX_TREE_STRING_BYTES: usize = 1024;
/// Every entry repeats its directory's extension and path, so a small tree can
/// expand without bound. The largest game directory needs about 45 MiB.
const MAX_ENTRY_METADATA_BYTES: usize = 128 * 1024 * 1024;

pub struct VpkParser {
    buffer: Vec<u8>,
    cursor: usize,
}

/// A VPK's directory together with the bytes it was read from.
pub(crate) struct StoredDirectory {
    /// The header and directory tree.
    pub bytes: Vec<u8>,
    pub header: VpkHeader,
    /// Each entry with the offset of its record in `bytes`.
    pub entries: Vec<(usize, VpkEntry)>,
}

impl VpkParser {
    pub fn new(buffer: Vec<u8>) -> Self {
        Self { buffer, cursor: 0 }
    }

    pub fn parse(buffer: Vec<u8>, options: VpkParseOptions) -> Result<VpkParsed> {
        let mut parser = Self::new(buffer);
        parser.parse_internal(options)
    }

    /// Reads only the VPK header + directory tree from a file on disk,
    /// returning just the entry list without generating any hashes or fingerprints.
    pub fn parse_directory_from_file(path: &Path) -> Result<Vec<VpkEntry>> {
        let mut file = File::open(path)?;
        let (_, _, entries) = Self::parse_directory_of(&mut file, None)?;
        Ok(entries)
    }

    /// Reads directory metadata and the inline prefix of each entry without loading archive payloads.
    pub fn parse_directory_with_preload_from_file(path: &Path) -> Result<Vec<(VpkEntry, Vec<u8>)>> {
        let mut file = File::open(path)?;
        let mut parser = Self::new(Self::read_directory_bytes(&mut file, None)?);
        let header = parser.parse_header()?;
        let tree_start = parser.cursor;
        parser.parse_directory_tree_with_preload(tree_start, header.tree_length as usize)
    }

    /// Parses a VPK on disk, hashing its contents in chunks so memory use
    /// stays at the size of the directory tree instead of the whole file.
    pub fn parse_file(path: &Path, options: VpkParseOptions) -> Result<VpkParsed> {
        let mut file = File::open(path)?;
        let (parser, header, entries) =
            Self::parse_directory_of(&mut file, options.max_directory_bytes)?;

        file.seek(SeekFrom::Start(0))?;
        let hashes = ContentHashes::of_reader(&mut file)?;
        parser.build_parsed(header, entries, hashes, options)
    }

    /// Parses a VPK on disk from its header and directory tree alone, for
    /// callers that never use the whole-file hashes. Matches `parse_file`
    /// except that `fingerprint.sha256` and `fingerprint.fast_hash` are empty
    /// and `dir_sha256` is `None`.
    pub fn parse_file_without_content_hashes(
        path: &Path,
        options: VpkParseOptions,
    ) -> Result<VpkParsed> {
        let mut file = File::open(path)?;
        let (parser, header, entries) =
            Self::parse_directory_of(&mut file, options.max_directory_bytes)?;
        let hashes = ContentHashes {
            size: file.metadata()?.len() as usize,
            fast_hash: String::new(),
            sha256: String::new(),
        };
        let options = VpkParseOptions {
            include_full_file_hash: false,
            ..options
        };
        parser.build_parsed(header, entries, hashes, options)
    }

    pub(crate) fn parse_stored_directory(file: &mut File) -> Result<StoredDirectory> {
        let mut parser = Self::new(Self::read_directory_bytes(file, None)?);
        let header = parser.parse_header()?;
        let tree_start = parser.cursor;
        let tree_length = header.tree_length as usize;
        let mut entries = Vec::new();
        parser.walk_directory_tree(tree_start, tree_length, false, |record, entry, _| {
            entries.push((record, entry));
        })?;
        parser.buffer.truncate(tree_start + tree_length);
        Ok(StoredDirectory {
            bytes: parser.buffer,
            header,
            entries,
        })
    }

    fn parse_directory_of(
        file: &mut File,
        max_directory_bytes: Option<usize>,
    ) -> Result<(Self, VpkHeader, Vec<VpkEntry>)> {
        let mut parser = Self::new(Self::read_directory_bytes(file, max_directory_bytes)?);
        let header = parser.parse_header()?;
        let tree_start = parser.cursor;
        let entries = parser.parse_directory_tree(tree_start, header.tree_length as usize)?;
        Ok((parser, header, entries))
    }

    /// Reads the header and directory tree, the only part of a VPK the parser
    /// walks. A file too short to hold them yields what it has, so the parser
    /// rejects it with the same error as the whole file in memory.
    fn read_directory_bytes(
        file: &mut File,
        max_directory_bytes: Option<usize>,
    ) -> Result<Vec<u8>> {
        let mut bytes = Vec::new();
        file.by_ref().take(28).read_to_end(&mut bytes)?;
        let mut probe = Self::new(bytes);
        if let Ok(header) = probe.parse_header() {
            ensure_directory_within(&header, max_directory_bytes)?;
            let directory_end = probe.cursor as u64 + u64::from(header.tree_length);
            // A directory past the end of the file is rejected from the header
            // alone, without buffering the file.
            if directory_end <= file.metadata()?.len() {
                let missing = directory_end.saturating_sub(probe.buffer.len() as u64);
                file.by_ref().take(missing).read_to_end(&mut probe.buffer)?;
            }
        }
        Ok(probe.buffer)
    }

    fn parse_internal(&mut self, options: VpkParseOptions) -> Result<VpkParsed> {
        let header = self.parse_header()?;
        ensure_directory_within(&header, options.max_directory_bytes)?;
        let tree_start = self.cursor;
        let entries = self.parse_directory_tree(tree_start, header.tree_length as usize)?;
        let hashes = ContentHashes::of_bytes(&self.buffer);
        self.build_parsed(header, entries, hashes, options)
    }

    fn build_parsed(
        &self,
        header: VpkHeader,
        entries: Vec<VpkEntry>,
        hashes: ContentHashes,
        options: VpkParseOptions,
    ) -> Result<VpkParsed> {
        let manifest_sha256 = self.generate_manifest_hash(&entries);
        let dir_sha256 = options
            .include_full_file_hash
            .then(|| hashes.sha256.clone());

        let fingerprint = self.generate_fingerprint(
            &entries,
            &header,
            hashes,
            &options.file_path,
            options.last_modified,
            options.include_merkle,
        );

        // Only include entries if requested
        let final_entries = if options.include_entries {
            entries
        } else {
            Vec::new()
        };

        Ok(VpkParsed {
            version: header.version,
            tree_length: header.tree_length,
            file_data_section_size: header.file_data_section_size,
            archive_md5_section_size: header.archive_md5_section_size,
            other_md5_section_size: header.other_md5_section_size,
            signature_section_size: header.signature_section_size,
            entries: final_entries,
            manifest_sha256,
            dir_sha256,
            fingerprint,
        })
    }

    fn parse_header(&mut self) -> Result<VpkHeader> {
        if self.buffer.len() < 12 {
            return Err(VpkError::BufferTooSmall {
                expected: 12,
                actual: self.buffer.len(),
            });
        }

        let signature = self.read_u32()?;
        if signature != VPK_SIGNATURE {
            return Err(VpkError::InvalidSignature {
                expected: VPK_SIGNATURE,
                actual: signature,
            });
        }

        let version = self.read_u32()?;
        if version != 1 && version != 2 {
            return Err(VpkError::Validation {
                message: format!("Unsupported VPK version {version}"),
            });
        }
        let tree_length = self.read_u32()?;

        let mut file_data_section_size = None;
        let mut archive_md5_section_size = None;
        let mut other_md5_section_size = None;
        let mut signature_section_size = None;

        if version >= 2 {
            if self.buffer.len() < 28 {
                return Err(VpkError::BufferTooSmall {
                    expected: 28,
                    actual: self.buffer.len(),
                });
            }

            file_data_section_size = Some(self.read_u32()?);
            archive_md5_section_size = Some(self.read_u32()?);
            other_md5_section_size = Some(self.read_u32()?);
            signature_section_size = Some(self.read_u32()?);
        }

        Ok(VpkHeader {
            signature,
            version,
            tree_length,
            file_data_section_size,
            archive_md5_section_size,
            other_md5_section_size,
            signature_section_size,
        })
    }

    fn parse_directory_tree(
        &mut self,
        tree_start: usize,
        tree_length: usize,
    ) -> Result<Vec<VpkEntry>> {
        let mut entries = Vec::new();
        self.walk_directory_tree(tree_start, tree_length, false, |_, entry, _| {
            entries.push(entry);
        })?;
        Ok(entries)
    }

    fn parse_directory_tree_with_preload(
        &mut self,
        tree_start: usize,
        tree_length: usize,
    ) -> Result<Vec<(VpkEntry, Vec<u8>)>> {
        let mut entries = Vec::new();
        self.walk_directory_tree(tree_start, tree_length, true, |_, entry, preload| {
            entries.push((entry, preload));
        })?;
        Ok(entries)
    }

    fn walk_directory_tree(
        &mut self,
        tree_start: usize,
        tree_length: usize,
        read_preload: bool,
        mut on_entry: impl FnMut(usize, VpkEntry, Vec<u8>),
    ) -> Result<()> {
        let tree_end = tree_start
            .checked_add(tree_length)
            .filter(|end| *end <= self.buffer.len())
            .ok_or_else(|| VpkError::Validation {
                message: "VPK directory exceeds its buffer".into(),
            })?;
        let mut closed = false;
        let mut metadata_budget = MAX_ENTRY_METADATA_BYTES;

        while self.cursor < tree_end {
            let ext = self.read_tree_string(tree_end)?;
            if ext.is_empty() {
                closed = true;
                break;
            }

            while self.cursor < tree_end {
                let path = self.read_tree_string(tree_end)?;
                if path.is_empty() {
                    break;
                }

                while self.cursor < tree_end {
                    let filename = self.read_tree_string(tree_end)?;
                    if filename.is_empty() {
                        break;
                    }

                    if tree_end.saturating_sub(self.cursor) < 18 {
                        return Err(VpkError::CursorOverrun {
                            cursor: self.cursor,
                            requested: 18,
                            buffer_size: tree_end,
                        });
                    }
                    metadata_budget = metadata_budget
                        .checked_sub(entry_metadata_bytes(&ext, &path, &filename))
                        .ok_or_else(|| VpkError::Validation {
                            message: format!(
                                "VPK directory expands past {} MiB of entry metadata",
                                MAX_ENTRY_METADATA_BYTES >> 20
                            ),
                        })?;
                    let record = self.cursor;
                    let entry = self.parse_entry(&ext, &path, &filename)?;
                    let preload_len = usize::from(entry.preload_bytes);
                    let end = self.cursor + preload_len;
                    let preload_slice = self
                        .buffer
                        .get(self.cursor..end)
                        .filter(|_| end <= tree_end)
                        .ok_or(VpkError::CursorOverrun {
                            cursor: self.cursor,
                            requested: preload_len,
                            buffer_size: tree_end,
                        })?;
                    let preload = if read_preload {
                        preload_slice.to_vec()
                    } else {
                        Vec::new()
                    };
                    self.cursor = end;
                    on_entry(record, entry, preload);
                }
            }
        }

        if !closed {
            return Err(VpkError::Validation {
                message: "VPK directory is missing its final terminator".into(),
            });
        }
        Ok(())
    }

    fn read_tree_string(&mut self, tree_end: usize) -> Result<String> {
        let remaining = &self.buffer[self.cursor..tree_end];
        let window = &remaining[..remaining.len().min(MAX_TREE_STRING_BYTES + 1)];
        let Some(length) = window.iter().position(|&byte| byte == 0) else {
            if window.len() > MAX_TREE_STRING_BYTES {
                return Err(VpkError::Validation {
                    message: format!("VPK directory string exceeds {MAX_TREE_STRING_BYTES} bytes"),
                });
            }
            return Err(VpkError::InvalidString);
        };
        let bytes = &window[..length];
        self.cursor += length + 1;
        Ok(match std::str::from_utf8(bytes) {
            Ok(text) => text.to_owned(),
            Err(_) => bytes.iter().map(|&byte| char::from(byte)).collect(),
        })
    }

    fn parse_entry(&mut self, ext: &str, path: &str, filename: &str) -> Result<VpkEntry> {
        if self.cursor + 18 > self.buffer.len() {
            return Err(VpkError::CursorOverrun {
                cursor: self.cursor,
                requested: 18,
                buffer_size: self.buffer.len(),
            });
        }

        let crc32 = self.read_u32()?;
        let preload_bytes = self.read_u16()?;
        let archive_index = self.read_u16()?;
        let entry_offset = self.read_u32()?;
        let entry_length = self.read_u32()?;
        let terminator = self.read_u16()?;

        let normalized_path = if path == " " { "" } else { path };
        let filename_with_ext = format!("{filename}.{ext}");
        let path_parts: Vec<&str> = [normalized_path, &filename_with_ext]
            .iter()
            .filter(|s| !s.is_empty())
            .copied()
            .collect();
        let full_path = path_parts.join("/");

        Ok(VpkEntry {
            full_path,
            path: normalized_path.to_string(),
            filename: filename.to_string(),
            ext: ext.to_string(),
            crc32_hex: format!("{:08x}", crc32),
            preload_bytes,
            archive_index,
            entry_offset,
            entry_length,
            terminator,
        })
    }

    fn generate_manifest_hash(&self, entries: &[VpkEntry]) -> String {
        let mut lines: Vec<String> = entries
            .iter()
            .map(|entry| {
                format!(
                    "{}\x00{}\n",
                    entry.full_path.to_lowercase(),
                    entry.crc32_hex
                )
            })
            .collect();
        lines.sort();
        let manifest_content = lines.join("");

        let mut hasher = Sha256::new();
        hasher.update(manifest_content.as_bytes());
        format!("{:x}", hasher.finalize())
    }

    fn generate_fingerprint(
        &self,
        entries: &[VpkEntry],
        header: &VpkHeader,
        hashes: ContentHashes,
        file_path: &str,
        last_modified: Option<DateTime<Utc>>,
        include_merkle: bool,
    ) -> VpkFingerprint {
        let has_multiparts = self.detect_multiparts(entries);
        let has_inline_data = self.detect_inline_data(entries);
        let content_signature = self.generate_content_signature(entries);

        let (merkle_root, merkle_leaves) = if include_merkle {
            let merkle_data = self.generate_merkle_hash(entries);
            (Some(merkle_data.root), Some(merkle_data.leaves))
        } else {
            (None, None)
        };

        VpkFingerprint {
            file_path: file_path.to_string(),
            file_size: hashes.size,
            last_modified: last_modified.map(|dt| dt.to_rfc3339()),
            fast_hash: hashes.fast_hash,
            sha256: hashes.sha256,
            content_signature,
            vpk_version: header.version,
            file_count: entries.len(),
            has_multiparts,
            has_inline_data,
            merkle_root,
            merkle_leaves,
        }
    }

    fn generate_content_signature(&self, entries: &[VpkEntry]) -> String {
        let junk_files: HashSet<&str> = ["thumbs.db", ".ds_store", "desktop.ini", ".tmp", ".temp"]
            .iter()
            .copied()
            .collect();

        let filtered_entries: Vec<&VpkEntry> = entries
            .iter()
            .filter(|entry| {
                let filename = entry.filename.to_lowercase();
                let full_path = entry.full_path.to_lowercase();
                if junk_files.contains(filename.as_str()) {
                    return false;
                }
                !junk_files.iter().any(|junk| full_path.contains(junk))
            })
            .collect();

        let mut tuples: Vec<String> = filtered_entries
            .iter()
            .map(|entry| {
                let normalized_path = entry.full_path.to_lowercase().replace('\\', "/");
                format!(
                    "{normalized_path}\x00{}\x00{}",
                    entry.entry_length, entry.crc32_hex
                )
            })
            .collect();

        tuples.sort();
        let content = tuples.join("\n");

        let mut hasher = Sha256::new();
        hasher.update(content.as_bytes());
        format!("{:x}", hasher.finalize())
    }

    fn generate_merkle_hash(&self, entries: &[VpkEntry]) -> MerkleData {
        let leaves: Vec<String> = entries
            .iter()
            .map(|entry| {
                let entry_data = format!(
                    "{}|{}|{}",
                    entry.full_path, entry.entry_length, entry.crc32_hex
                );
                let mut hasher = Sha256::new();
                hasher.update(entry_data.as_bytes());
                format!("{:x}", hasher.finalize())
            })
            .collect();

        let mut sorted_leaves = leaves.clone();
        sorted_leaves.sort();

        let merkle_content = sorted_leaves.join("");
        let mut hasher = Sha256::new();
        hasher.update(merkle_content.as_bytes());
        let root = format!("{:x}", hasher.finalize());

        MerkleData { root, leaves }
    }

    fn detect_multiparts(&self, entries: &[VpkEntry]) -> bool {
        entries
            .iter()
            .any(|entry| entry.archive_index != 0x7fff && entry.archive_index > 0)
    }

    fn detect_inline_data(&self, entries: &[VpkEntry]) -> bool {
        entries.iter().any(|entry| entry.preload_bytes > 0)
    }

    fn read_u32(&mut self) -> Result<u32> {
        if self.cursor + 4 > self.buffer.len() {
            return Err(VpkError::CursorOverrun {
                cursor: self.cursor,
                requested: 4,
                buffer_size: self.buffer.len(),
            });
        }

        let value = u32::from_le_bytes([
            self.buffer[self.cursor],
            self.buffer[self.cursor + 1],
            self.buffer[self.cursor + 2],
            self.buffer[self.cursor + 3],
        ]);
        self.cursor += 4;
        Ok(value)
    }

    fn read_u16(&mut self) -> Result<u16> {
        if self.cursor + 2 > self.buffer.len() {
            return Err(VpkError::CursorOverrun {
                cursor: self.cursor,
                requested: 2,
                buffer_size: self.buffer.len(),
            });
        }

        let value = u16::from_le_bytes([self.buffer[self.cursor], self.buffer[self.cursor + 1]]);
        self.cursor += 2;
        Ok(value)
    }
}

/// Heap and inline bytes one parsed entry holds: its four strings, including
/// the joined `full_path`, its CRC hex, and its slot in the entry list.
fn entry_metadata_bytes(ext: &str, path: &str, filename: &str) -> usize {
    let strings = ext.len() + path.len() + filename.len();
    let full_path = strings + 2;
    size_of::<(VpkEntry, Vec<u8>)>() + 8 + strings + full_path
}

fn ensure_directory_within(header: &VpkHeader, max_directory_bytes: Option<usize>) -> Result<()> {
    match max_directory_bytes {
        Some(max_directory_bytes) if header.tree_length as usize > max_directory_bytes => {
            Err(VpkError::DirectoryTooLarge {
                tree_length: header.tree_length,
                max_directory_bytes,
            })
        }
        _ => Ok(()),
    }
}

/// Whole-file hashes, computed in one pass over either a buffer or a reader.
struct ContentHashes {
    size: usize,
    fast_hash: String,
    sha256: String,
}

impl ContentHashes {
    fn of_bytes(bytes: &[u8]) -> Self {
        let mut hasher = ContentHasher::new();
        hasher.update(bytes);
        hasher.finish()
    }

    fn of_reader(reader: &mut impl Read) -> Result<Self> {
        let mut hasher = ContentHasher::new();
        let mut chunk = vec![0u8; HASH_CHUNK_SIZE];
        loop {
            let read = reader.read(&mut chunk)?;
            if read == 0 {
                return Ok(hasher.finish());
            }
            hasher.update(&chunk[..read]);
        }
    }
}

struct ContentHasher {
    size: usize,
    xxhash: XxHash64,
    sha256: Sha256,
}

impl ContentHasher {
    fn new() -> Self {
        Self {
            size: 0,
            xxhash: XxHash64::with_seed(0),
            sha256: Sha256::new(),
        }
    }

    fn update(&mut self, bytes: &[u8]) {
        self.size += bytes.len();
        self.xxhash.write(bytes);
        self.sha256.update(bytes);
    }

    fn finish(self) -> ContentHashes {
        ContentHashes {
            size: self.size,
            fast_hash: format!("{:016x}", self.xxhash.finish()),
            sha256: format!("{:x}", self.sha256.finalize()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FIXTURE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/data/pak95_dir.vpk");

    fn options() -> VpkParseOptions {
        VpkParseOptions {
            include_full_file_hash: true,
            include_merkle: true,
            include_entries: true,
            ..VpkParseOptions::default()
        }
    }

    #[test]
    fn parse_file_matches_buffer_parse() {
        let from_buffer = VpkParser::parse(std::fs::read(FIXTURE).unwrap(), options()).unwrap();
        let from_file = VpkParser::parse_file(Path::new(FIXTURE), options()).unwrap();

        assert_eq!(
            serde_json::to_value(&from_file).unwrap(),
            serde_json::to_value(&from_buffer).unwrap()
        );
        assert_eq!(
            from_file.dir_sha256.as_deref(),
            Some(from_file.fingerprint.sha256.as_str())
        );
    }

    #[test]
    fn parse_without_content_hashes_leaves_only_those_hashes_out() {
        let hashed = VpkParser::parse_file(Path::new(FIXTURE), options()).unwrap();
        let unhashed =
            VpkParser::parse_file_without_content_hashes(Path::new(FIXTURE), options()).unwrap();

        let mut expected = serde_json::to_value(&hashed).unwrap();
        expected["dirSha256"] = serde_json::Value::Null;
        expected["fingerprint"]["sha256"] = "".into();
        expected["fingerprint"]["fastHash"] = "".into();
        assert_eq!(serde_json::to_value(&unhashed).unwrap(), expected);
    }

    #[test]
    fn a_malformed_file_fails_from_disk_as_it_does_in_memory() {
        let mut short_v2_header = VPK_SIGNATURE.to_le_bytes().to_vec();
        short_v2_header.extend_from_slice(&2u32.to_le_bytes());
        short_v2_header.extend_from_slice(&0u32.to_le_bytes());
        let mut directory_past_end = short_v2_header.clone();
        directory_past_end[8..12].copy_from_slice(&64u32.to_le_bytes());
        directory_past_end.extend_from_slice(&[0u8; 20]);

        let path =
            std::env::temp_dir().join(format!("vpk-parser-malformed-{}", std::process::id()));
        for bytes in [b"not a vpk\n".to_vec(), short_v2_header, directory_past_end] {
            std::fs::write(&path, &bytes).unwrap();
            let from_disk = VpkParser::parse_file(&path, options()).unwrap_err();
            let in_memory = VpkParser::parse(bytes, options()).unwrap_err();
            assert_eq!(from_disk.to_string(), in_memory.to_string());
        }
        std::fs::remove_file(&path).unwrap();
    }

    fn directory_sharing(ext: &[u8], path: &[u8], entries: usize) -> Vec<u8> {
        let mut tree = [ext, b"\0", path, b"\0"].concat();
        for _ in 0..entries {
            tree.extend_from_slice(b"a\0");
            tree.extend_from_slice(&[0; 4]);
            tree.extend_from_slice(&0u16.to_le_bytes());
            tree.extend_from_slice(&0x7fffu16.to_le_bytes());
            tree.extend_from_slice(&[0; 8]);
            tree.extend_from_slice(&0xffffu16.to_le_bytes());
        }
        tree.extend_from_slice(b"\0\0\0");

        let mut vpk = VPK_SIGNATURE.to_le_bytes().to_vec();
        vpk.extend_from_slice(&1u32.to_le_bytes());
        vpk.extend_from_slice(&(tree.len() as u32).to_le_bytes());
        vpk.extend_from_slice(&tree);
        vpk
    }

    #[test]
    fn a_directory_that_repeats_long_strings_is_rejected_before_expanding() {
        let long_extension = directory_sharing(&vec![b'x'; 1024 * 1024], b"p", 10_000);
        let error = VpkParser::parse(long_extension, options()).unwrap_err();
        assert!(error.to_string().contains("string exceeds"), "{error}");

        let longest = vec![b'x'; MAX_TREE_STRING_BYTES];
        let many_entries = directory_sharing(&longest, &longest, 40_000);
        let error = VpkParser::parse(many_entries, options()).unwrap_err();
        assert!(error.to_string().contains("entry metadata"), "{error}");
    }

    #[test]
    fn a_directory_above_the_limit_is_rejected_before_it_is_read() {
        const TREE_LENGTH: usize = 4096;
        // A zero-filled tree is a valid empty directory, so the file parses
        // unless the limit rejects it.
        let mut bytes = VPK_SIGNATURE.to_le_bytes().to_vec();
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&(TREE_LENGTH as u32).to_le_bytes());
        bytes.resize(28 + TREE_LENGTH, 0);
        let path =
            std::env::temp_dir().join(format!("vpk-parser-oversized-{}", std::process::id()));
        std::fs::write(&path, &bytes).unwrap();
        let limited_to = |max_directory_bytes| VpkParseOptions {
            max_directory_bytes: Some(max_directory_bytes),
            ..options()
        };

        let above_limit = limited_to(TREE_LENGTH - 1);
        for rejected in [
            VpkParser::parse_file(&path, above_limit.clone()),
            VpkParser::parse(bytes, above_limit),
        ] {
            assert_eq!(
                rejected.unwrap_err().to_string(),
                "VPK directory is 4096 bytes, above the limit of 4095 bytes"
            );
        }

        let mut file = File::open(&path).unwrap();
        VpkParser::read_directory_bytes(&mut file, Some(TREE_LENGTH - 1)).unwrap_err();
        assert_eq!(file.stream_position().unwrap(), 28);

        let unlimited = VpkParser::parse_file(&path, options()).unwrap();
        let at_limit = VpkParser::parse_file(&path, limited_to(TREE_LENGTH)).unwrap();
        assert_eq!(
            serde_json::to_value(&at_limit).unwrap(),
            serde_json::to_value(&unlimited).unwrap()
        );
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn chunked_hashes_match_single_pass() {
        let bytes: Vec<u8> = (0..HASH_CHUNK_SIZE * 2 + 17)
            .map(|i| (i % 251) as u8)
            .collect();
        let streamed = ContentHashes::of_reader(&mut bytes.as_slice()).unwrap();
        let whole = ContentHashes::of_bytes(&bytes);

        assert_eq!(streamed.size, bytes.len());
        assert_eq!(streamed.fast_hash, whole.fast_hash);
        assert_eq!(streamed.sha256, whole.sha256);
    }
}
