//! Where a VPK keeps its entries' data. A split VPK holds only the directory:
//! the data sits in numbered parts beside it (`pak01_000.vpk` for
//! `pak01_dir.vpk`), so neither file works without the other.

use crate::error::{Result, VpkError};
use crate::parser::{StoredDirectory, VpkParser};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, BufWriter, ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

/// The archive index of an entry whose data is in the VPK itself.
const INLINE_ARCHIVE_INDEX: u16 = 0x7fff;
const COPY_BUFFER_SIZE: usize = 1024 * 1024;

/// A VPK on disk that has the data of all its entries.
pub struct VpkLayout {
    path: PathBuf,
    directory: StoredDirectory,
    inline_length: u64,
    parts: BTreeMap<u16, Part>,
}

struct Part {
    path: PathBuf,
    /// How far into the part its entries reach.
    length: u64,
}

impl VpkLayout {
    /// Reads the directory and checks that the VPK and the parts it refers to
    /// are long enough to hold every entry. CRCs aren't checked: the game
    /// loads entries whose CRC is wrong.
    pub fn open(path: &Path) -> Result<Self> {
        let mut file = File::open(path)?;
        let directory = VpkParser::parse_stored_directory(&mut file)?;

        let mut needed: BTreeMap<u16, u64> = BTreeMap::new();
        for (_, entry) in directory
            .entries
            .iter()
            .filter(|(_, entry)| entry.entry_length > 0)
        {
            let end = u64::from(entry.entry_offset) + u64::from(entry.entry_length);
            let length = needed.entry(entry.archive_index).or_default();
            *length = end.max(*length);
        }

        let stored = file.metadata()?.len() - directory.bytes.len() as u64;
        let needed_inline = needed.remove(&INLINE_ARCHIVE_INDEX).unwrap_or(0);
        ensure_holds(path, needed_inline, stored)?;
        // Version 2 can store MD5 and signature sections after the data.
        let header = &directory.header;
        let data_length = header.file_data_section_size.map_or(stored, u64::from);
        let inline_length = data_length.clamp(needed_inline, stored);
        // The game exits when an MD5 section is cut short. It only reads the
        // second one if it has its usual 48 bytes, and can do without the
        // signature.
        let md5_length = u64::from(header.archive_md5_section_size.unwrap_or(0))
            + if header.other_md5_section_size == Some(48) {
                48
            } else {
                0
            };
        if md5_length > 0 {
            ensure_holds(path, data_length + md5_length, stored)?;
        }

        let parts = needed
            .into_iter()
            .map(|(index, length)| {
                let path = find_part(path, index)?;
                ensure_holds(&path, length, fs::metadata(&path)?.len())?;
                Ok((index, Part { path, length }))
            })
            .collect::<Result<_>>()?;

        Ok(Self {
            path: path.to_path_buf(),
            directory,
            inline_length,
            parts,
        })
    }

    /// The parts holding entry data, none when the VPK works on its own.
    pub fn parts(&self) -> impl Iterator<Item = &Path> {
        self.parts.values().map(|part| part.path.as_path())
    }

    /// How much data the joined VPK holds. The game reads positions in a VPK as
    /// signed 32-bit numbers, so one that would pass 2 GiB can't be joined.
    pub fn joined_length(&self) -> Result<u32> {
        let parts: u64 = self.parts.values().map(|part| part.length).sum();
        let length = self.inline_length + parts;
        if self.directory.bytes.len() as u64 + length > i32::MAX as u64 {
            return Err(VpkError::JoinedTooLarge);
        }
        Ok(length as u32)
    }

    /// Writes the VPK and its parts as one VPK that works on its own. The
    /// directory only changes where it points into a part. The MD5 and
    /// signature sections describe the split files, so they are left out.
    pub fn write_joined(&self, output: impl Write) -> io::Result<()> {
        let joined_length = self.joined_length().map_err(io::Error::other)?;
        let mut starts = BTreeMap::new();
        let mut end = self.inline_length as u32;
        for (&index, part) in &self.parts {
            starts.insert(index, end);
            end += part.length as u32;
        }

        let mut directory = self.directory.bytes.clone();
        if self.directory.header.version >= 2 {
            directory[12..16].copy_from_slice(&joined_length.to_le_bytes());
            directory[16..28].fill(0);
        }
        for (record, entry) in &self.directory.entries {
            if entry.archive_index == INLINE_ARCHIVE_INDEX {
                continue;
            }
            // An entry without data can name a part that was never written.
            let offset = match starts.get(&entry.archive_index) {
                Some(start) if entry.entry_length > 0 => start + entry.entry_offset,
                _ => 0,
            };
            directory[record + 6..record + 8].copy_from_slice(&INLINE_ARCHIVE_INDEX.to_le_bytes());
            directory[record + 8..record + 12].copy_from_slice(&offset.to_le_bytes());
        }

        let mut output = BufWriter::with_capacity(COPY_BUFFER_SIZE, output);
        output.write_all(&directory)?;
        let mut inline = File::open(&self.path)?;
        inline.seek(SeekFrom::Start(self.directory.bytes.len() as u64))?;
        copy_exactly(inline, self.inline_length, &mut output)?;
        for part in self.parts.values() {
            copy_exactly(File::open(&part.path)?, part.length, &mut output)?;
        }
        output.flush()
    }
}

/// The number in a name like `pak01_000.vpk`, which a part of a split VPK has.
pub fn part_index(path: &Path) -> Option<u16> {
    let (_, number) = path.file_stem()?.to_str()?.rsplit_once('_')?;
    let is_part = path.extension()?.eq_ignore_ascii_case("vpk")
        && number.len() >= 3
        && number.bytes().all(|byte| byte.is_ascii_digit());
    is_part.then(|| number.parse().ok()).flatten()
}

/// Whether `part` is named as a part of `vpk`. Like the game, this ignores
/// case.
pub fn is_part_of(part: &Path, vpk: &Path) -> bool {
    part.parent() == vpk.parent()
        && part_index(part)
            .is_some_and(|index| part_name(vpk, index).eq_ignore_ascii_case(&file_name(part)))
}

fn part_name(vpk: &Path, index: u16) -> String {
    let stem = vpk.file_stem().unwrap_or_default().to_string_lossy();
    let base = match stem.rsplit_once('_') {
        Some((base, ending)) if ending.eq_ignore_ascii_case("dir") => base,
        _ => &stem,
    };
    format!("{base}_{index:03}.vpk")
}

fn find_part(vpk: &Path, index: u16) -> Result<PathBuf> {
    let part = part_name(vpk, index);
    for entry in fs::read_dir(vpk.parent().unwrap_or(vpk))? {
        let entry = entry?;
        if entry.file_name().eq_ignore_ascii_case(&part) && entry.path().is_file() {
            return Ok(entry.path());
        }
    }
    Err(VpkError::MissingPart { part })
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn ensure_holds(path: &Path, needed: u64, stored: u64) -> Result<()> {
    if needed > stored {
        return Err(VpkError::DataCutShort {
            file: file_name(path),
            needed,
            stored,
        });
    }
    Ok(())
}

/// The file can have shrunk since its length was checked.
fn copy_exactly(source: impl Read, length: u64, output: &mut impl Write) -> io::Result<()> {
    if io::copy(&mut source.take(length), output)? < length {
        return Err(ErrorKind::UnexpectedEof.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MD5_SECTIONS: &[u8] = b"stale checksums";

    /// A version 2 VPK with inline data, two parts and stale MD5 sections.
    fn split_vpk() -> Vec<u8> {
        let inline: &[u8] = b"-inline-";
        let mut tree = b"txt\0folder\0".to_vec();
        for (name, archive_index, offset, preload, length) in [
            ("inline", INLINE_ARCHIVE_INDEX, 1u32, "", 6u32),
            ("preload", 0, 2, "pre", 4),
            ("second", 1, 0, "", 5),
            ("empty", 7, 9, "only preload", 0),
        ] {
            tree.extend_from_slice(name.as_bytes());
            tree.push(0);
            tree.extend_from_slice(&0xc4c4c4c4u32.to_le_bytes());
            tree.extend_from_slice(&(preload.len() as u16).to_le_bytes());
            tree.extend_from_slice(&archive_index.to_le_bytes());
            tree.extend_from_slice(&offset.to_le_bytes());
            tree.extend_from_slice(&length.to_le_bytes());
            tree.extend_from_slice(&0xffffu16.to_le_bytes());
            tree.extend_from_slice(preload.as_bytes());
        }
        tree.extend_from_slice(b"\0\0\0");
        let mut vpk = 0x55aa1234u32.to_le_bytes().to_vec();
        for field in [2, tree.len(), inline.len(), MD5_SECTIONS.len(), 0, 0] {
            vpk.extend_from_slice(&(field as u32).to_le_bytes());
        }
        [&vpk, &tree, inline, MD5_SECTIONS].concat()
    }

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vpk-layout-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Name, CRC and data of each entry of a VPK that works on its own.
    fn contents(path: &Path) -> Vec<(String, String, String)> {
        let vpk = fs::read(path).unwrap();
        let tree_length = u32::from_le_bytes(vpk[8..12].try_into().unwrap()) as usize;
        let data = &vpk[28 + tree_length..];
        VpkParser::parse_directory_with_preload_from_file(path)
            .unwrap()
            .into_iter()
            .map(|(entry, mut bytes)| {
                assert_eq!(entry.archive_index, INLINE_ARCHIVE_INDEX);
                let start = entry.entry_offset as usize;
                bytes.extend_from_slice(&data[start..start + entry.entry_length as usize]);
                (
                    entry.filename,
                    entry.crc32_hex,
                    String::from_utf8(bytes).unwrap(),
                )
            })
            .collect()
    }

    #[test]
    fn a_split_vpk_joins_into_one_with_the_same_entries() {
        let dir = scratch_dir("join");
        let path = dir.join("pak01_DIR.vpk");
        fs::write(&path, split_vpk()).unwrap();
        fs::write(dir.join("PAK01_000.vpk"), b"??load").unwrap();
        fs::write(dir.join("pak01_001.VPK"), b"other").unwrap();
        let mut split = VpkLayout::open(&path).unwrap();
        assert_eq!(
            split.parts().collect::<Vec<_>>(),
            [dir.join("PAK01_000.vpk"), dir.join("pak01_001.VPK")]
        );

        let joined = dir.join("joined.vpk");
        split.write_joined(File::create(&joined).unwrap()).unwrap();

        let expected = [
            ("inline", "inline"),
            ("preload", "preload"),
            ("second", "other"),
            ("empty", "only preload"),
        ]
        .map(|(name, data)| (name.to_string(), "c4c4c4c4".to_string(), data.to_string()));
        assert_eq!(contents(&joined), expected);
        let layout = VpkLayout::open(&joined).unwrap();
        assert_eq!(layout.parts().count(), 0);
        let data_length = b"-inline-??loadother".len() as u32;
        assert_eq!(
            layout.directory.header.file_data_section_size,
            Some(data_length)
        );
        assert_eq!(layout.directory.header.archive_md5_section_size, Some(0));
        assert_eq!(
            fs::metadata(&joined).unwrap().len(),
            layout.directory.bytes.len() as u64 + u64::from(data_length)
        );

        split.inline_length = i32::MAX as u64;
        assert!(matches!(
            split.joined_length(),
            Err(VpkError::JoinedTooLarge)
        ));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn data_that_is_not_all_there_is_reported() {
        let dir = scratch_dir("incomplete");
        let path = dir.join("pak01_dir.vpk");
        let complete = split_vpk();
        fs::write(&path, &complete).unwrap();
        let error = || VpkLayout::open(&path).err().unwrap();

        fs::write(dir.join("pak01_000.vpk"), b"??load").unwrap();
        assert!(matches!(error(), VpkError::MissingPart { part } if part == "pak01_001.vpk"));

        fs::write(dir.join("pak01_001.vpk"), b"othe").unwrap();
        assert!(matches!(error(), VpkError::DataCutShort { file, .. } if file == "pak01_001.vpk"));

        for missing in [1, MD5_SECTIONS.len() + 2] {
            fs::write(&path, &complete[..complete.len() - missing]).unwrap();
            assert!(
                matches!(error(), VpkError::DataCutShort { file, .. } if file == "pak01_dir.vpk")
            );
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
