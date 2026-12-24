use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use vpk_parser::VpkParser;

use crate::error::{Result, Source2Error};
use crate::preview_report::{
    PreviewDependency, PreviewEvidence, PreviewIssue, PreviewIssueKind, PreviewReport,
};

const VPK_SIGNATURE: u32 = 0x55aa1234;

struct EntryInfo {
    full_path: String,
    archive_index: u16,
    entry_offset: u32,
    entry_length: u32,
    preload: Vec<u8>,
}

/// Suffix of the sidecar that redirects companion-archive lookups: a file named
/// `<name>.vpk.origin` beside a VPK holds the absolute directory its `_NNN.vpk`
/// companions live in.
///
/// This exists for staged copies. A `_dir.vpk` can be copied somewhere else and
/// parsed from there, but copying its companions along is not always viable —
/// the base game's pak is a 6 MB directory file in front of ~100 companion
/// archives totalling tens of gigabytes. The sidecar lets the staged directory
/// file resolve entry payloads read-only from where the companions actually are.
pub const ORIGIN_SIDECAR_SUFFIX: &str = ".origin";

/// Path of the origin sidecar belonging to `vpk_path`.
pub fn origin_sidecar_path(vpk_path: &Path) -> PathBuf {
    let mut name = vpk_path.file_name().unwrap_or_default().to_os_string();
    name.push(ORIGIN_SIDECAR_SUFFIX);
    vpk_path.with_file_name(name)
}

/// Directory to resolve `_NNN.vpk` companions in: the one named by the origin
/// sidecar when it exists and still points at a directory, else the VPK's own.
pub fn companion_dir(vpk_path: &Path) -> PathBuf {
    if let Ok(text) = fs::read_to_string(origin_sidecar_path(vpk_path)) {
        let origin = PathBuf::from(text.trim());
        if origin.is_dir() {
            return origin;
        }
    }
    vpk_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf()
}

pub struct VpkArchive {
    path: PathBuf,
    companion_dir: PathBuf,
    data_section_start: usize,
    inline_data_length: Option<u32>,
    entries: Vec<EntryInfo>,
    entry_index: HashMap<String, usize>,
    /// An unpacked file tree that shadows the archive. When the Foundry has an
    /// editable workspace open, a file present there is the user's edited
    /// version of that entry, so previews must read it instead of the packed
    /// original.
    overlay_dir: Option<PathBuf>,
    fallbacks: Vec<Arc<VpkArchive>>,
    evidence: Option<Mutex<PreviewEvidence>>,
}

impl VpkArchive {
    pub fn open(vpk_path: &Path) -> Result<Self> {
        Self::open_with_companions(vpk_path, companion_dir(vpk_path))
    }

    /// Open the archive with its `_NNN.vpk` companions read from its own
    /// directory, ignoring any origin sidecar.
    pub fn open_in_place(vpk_path: &Path) -> Result<Self> {
        let own_dir = vpk_path.parent().unwrap_or_else(|| Path::new("."));
        Self::open_with_companions(vpk_path, own_dir.to_path_buf())
    }

    fn open_with_companions(vpk_path: &Path, companion_dir: PathBuf) -> Result<Self> {
        let mut file = fs::File::open(vpk_path)?;
        let mut buffer = [0u8; 12];
        file.read_exact(&mut buffer)?;

        let sig = u32::from_le_bytes(buffer[0..4].try_into().unwrap());
        if sig != VPK_SIGNATURE {
            return Err(Source2Error::Vpk("bad VPK signature".into()));
        }

        let version = u32::from_le_bytes(buffer[4..8].try_into().unwrap());
        if version != 1 && version != 2 {
            return Err(Source2Error::Vpk(format!(
                "unsupported VPK version {version}"
            )));
        }
        let tree_length = u32::from_le_bytes(buffer[8..12].try_into().unwrap()) as usize;
        let tree_start: usize = if version >= 2 { 28 } else { 12 };
        let data_section_start = tree_start + tree_length;
        let inline_data_length = if version == 2 {
            let mut rest = [0; 16];
            file.read_exact(&mut rest)?;
            Some(u32::from_le_bytes(rest[..4].try_into().unwrap()))
        } else {
            None
        };

        let parsed_entries = VpkParser::parse_directory_with_preload_from_file(vpk_path)
            .map_err(|e| Source2Error::Vpk(format!("failed to parse VPK directory: {e}")))?;

        let entries: Vec<EntryInfo> = parsed_entries
            .into_iter()
            .map(|(entry, preload)| EntryInfo {
                full_path: entry.full_path,
                archive_index: entry.archive_index,
                entry_offset: entry.entry_offset,
                entry_length: entry.entry_length,
                preload,
            })
            .collect();
        let mut entry_index = HashMap::with_capacity(entries.len());
        for (index, entry) in entries.iter().enumerate() {
            entry_index
                .entry(entry.full_path.to_ascii_lowercase())
                .or_insert(index);
        }

        Ok(Self {
            path: vpk_path.to_path_buf(),
            companion_dir,
            data_section_start,
            inline_data_length,
            entries,
            entry_index,
            overlay_dir: None,
            fallbacks: Vec::new(),
            evidence: None,
        })
    }

    /// Open the archive with an unpacked tree shadowing it (see `overlay_dir`).
    pub fn open_with_overlay(vpk_path: &Path, overlay_dir: Option<&Path>) -> Result<Self> {
        let mut archive = Self::open(vpk_path)?;
        archive.overlay_dir = overlay_dir
            .filter(|dir| dir.is_dir())
            .map(Path::to_path_buf);
        Ok(archive)
    }

    /// The overlay's path for an entry, if the overlay holds one. Entry paths
    /// come from the VPK directory, so they are already relative and separator-
    /// normalized, but a `..` is rejected rather than trusted.
    fn overlay_path(&self, entry_path: &str) -> Option<PathBuf> {
        let overlay_dir = self.overlay_dir.as_ref()?;
        let path = overlay_dir.join(sanitize_relative(entry_path)?);
        path.is_file().then_some(path)
    }

    /// Read missing resources from lower-priority archives without unpacking them.
    pub fn with_fallbacks(mut self, fallbacks: Vec<Arc<VpkArchive>>) -> Self {
        self.fallbacks = fallbacks;
        self
    }

    /// Enable evidence only for this request; shared cached base archives remain immutable.
    pub fn with_preview_report(mut self) -> Self {
        self.evidence = Some(Mutex::new(PreviewEvidence::default()));
        self
    }

    pub fn preview_report(&self) -> PreviewReport {
        crate::preview_report::snapshot(&self.evidence)
    }

    /// Return the archive's stored path for an entry (preserving case), without reading its bytes.
    pub fn entry_path(&self, entry_path: &str) -> Option<&str> {
        let key = entry_key(entry_path);
        self.entry_index
            .get(&key)
            .map(|&index| self.entries[index].full_path.as_str())
    }

    /// Return the actual byte source without reading it. A present corrupt override still wins.
    pub fn entry_source(&self, entry_path: &str) -> Option<PreviewDependency> {
        let key = entry_key(entry_path);
        let overlay = self.overlay_path(entry_path).is_some();
        if overlay || self.entry_index.contains_key(&key) {
            return Some(PreviewDependency {
                path: key,
                archive: self.path.to_string_lossy().into_owned(),
                overlay,
            });
        }
        self.fallback_for(entry_path)?.entry_source(entry_path)
    }

    pub fn record_preview_issue(
        &self,
        path: &str,
        kind: PreviewIssueKind,
        detail: impl Into<String>,
    ) {
        if let Some(evidence) = &self.evidence {
            evidence
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .issue(PreviewIssue {
                    path: path.to_string(),
                    kind,
                    detail: detail.into(),
                });
        }
    }

    pub fn record_preview_error(&self, path: &str, error: &Source2Error) {
        let kind = match error {
            Source2Error::EntryNotFound(_) => PreviewIssueKind::MissingDependency,
            Source2Error::UnsupportedFormat(_) => PreviewIssueKind::Unsupported,
            _ => match self.entry_source(path) {
                Some(source) if source.overlay || source.archive == self.path.to_string_lossy() => {
                    PreviewIssueKind::CorruptOverride
                }
                _ => PreviewIssueKind::InvalidGameAsset,
            },
        };
        self.record_preview_issue(path, kind, error.to_string());
    }

    fn record_read(&self, path: &str, result: &Result<Vec<u8>>) {
        if self.evidence.is_none() {
            return;
        }
        if let Some(source) = self.entry_source(path)
            && let Some(evidence) = &self.evidence
        {
            evidence
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .dependency(source);
        }
        if let Err(error) = result {
            self.record_preview_error(path, error);
        }
    }

    pub fn list_entries(&self) -> Vec<String> {
        self.entries
            .iter()
            .map(|entry| entry.full_path.clone())
            .collect()
    }

    pub fn entry_paths(&self) -> impl Iterator<Item = &str> {
        self.entries.iter().map(|entry| entry.full_path.as_str())
    }

    pub fn entry_paths_with_sizes(&self) -> impl Iterator<Item = (&str, u32)> {
        self.entries.iter().map(|entry| {
            (
                entry.full_path.as_str(),
                entry.entry_length.saturating_add(entry.preload.len() as u32),
            )
        })
    }

    /// An entry's unpacked size, read from the directory without touching its data.
    pub fn entry_size(&self, entry_path: &str) -> Option<u64> {
        let key = entry_key(entry_path);
        self.entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
            .map(|entry| entry.preload.len() as u64 + u64::from(entry.entry_length))
    }

    pub fn contains_entry(&self, entry_path: &str) -> bool {
        self.overlay_path(entry_path).is_some()
            || self.entry_index.contains_key(&entry_key(entry_path))
            || self.fallback_for(entry_path).is_some()
    }

    fn fallback_for(&self, entry_path: &str) -> Option<&VpkArchive> {
        self.fallbacks
            .iter()
            .find(|archive| archive.contains_entry(entry_path))
            .map(Arc::as_ref)
    }

    /// Whether an entry stores a prefix in the directory tree. Extraction includes this prefix.
    pub fn has_preload_bytes(&self, entry_path: &str) -> bool {
        let key = entry_key(entry_path);
        self.entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
            .is_some_and(|entry| !entry.preload.is_empty())
    }

    pub fn extract_entry(&self, entry_path: &str) -> Result<Vec<u8>> {
        let result = self.extract_entry_inner(entry_path);
        self.record_read(entry_path, &result);
        result
    }

    fn extract_entry_inner(&self, entry_path: &str) -> Result<Vec<u8>> {
        if let Some(overlay) = self.overlay_path(entry_path) {
            return Ok(fs::read(overlay)?);
        }
        let key = entry_key(entry_path);
        let Some(entry) = self
            .entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
        else {
            return match self.fallback_for(entry_path) {
                Some(archive) => archive.extract_entry(entry_path),
                None => Err(Source2Error::EntryNotFound(entry_path.to_string())),
            };
        };
        self.read_entry(entry)
    }

    /// Check that all of an entry's data is in its archive file, without reading it.
    pub fn check_entry(&self, entry_path: &str) -> Result<()> {
        if self.overlay_path(entry_path).is_some() {
            return Ok(());
        }
        let key = entry_key(entry_path);
        let Some(entry) = self
            .entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
        else {
            return match self.fallback_for(entry_path) {
                Some(archive) => archive.check_entry(entry_path),
                None => Err(Source2Error::EntryNotFound(entry_path.to_string())),
            };
        };
        if entry.entry_length > 0 {
            self.open_payload(entry)?;
        }
        Ok(())
    }

    /// Reject oversized preview assets before allocating their archive payload.
    pub fn extract_entry_limited(&self, entry_path: &str, max_bytes: usize) -> Result<Vec<u8>> {
        let result = self.extract_entry_limited_inner(entry_path, max_bytes);
        self.record_read(entry_path, &result);
        result
    }

    fn extract_entry_limited_inner(&self, entry_path: &str, max_bytes: usize) -> Result<Vec<u8>> {
        let too_large =
            || Source2Error::Vpk(format!("entry exceeds preview byte limit: {entry_path}"));
        if let Some(overlay) = self.overlay_path(entry_path) {
            let file = fs::File::open(overlay)?;
            if file.metadata()?.len() > max_bytes as u64 {
                return Err(too_large());
            }
            let mut bytes = Vec::new();
            file.take(max_bytes.saturating_add(1) as u64)
                .read_to_end(&mut bytes)?;
            if bytes.len() > max_bytes {
                return Err(too_large());
            }
            return Ok(bytes);
        }
        let key = entry_key(entry_path);
        if let Some(entry) = self
            .entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
        {
            if entry.preload.len() as u64 + u64::from(entry.entry_length) > max_bytes as u64 {
                return Err(too_large());
            }
            return self.read_entry(entry);
        }
        match self.fallback_for(entry_path) {
            Some(archive) => archive.extract_entry_limited(entry_path, max_bytes),
            None => Err(Source2Error::EntryNotFound(entry_path.to_string())),
        }
    }

    /// At most `max_len` bytes of an entry from `offset`, and the entry's full
    /// size. Reads only that range: entries are stored uncompressed, so this
    /// seeks instead of extracting the whole entry.
    pub fn read_entry_range(
        &self,
        entry_path: &str,
        offset: u64,
        max_len: u64,
    ) -> Result<(Vec<u8>, u64)> {
        if let Some(overlay) = self.overlay_path(entry_path) {
            let mut file = fs::File::open(overlay)?;
            let size = file.metadata()?.len();
            file.seek(SeekFrom::Start(offset.min(size)))?;
            let mut bytes = Vec::new();
            file.take(max_len).read_to_end(&mut bytes)?;
            return Ok((bytes, size));
        }
        let key = entry_key(entry_path);
        let Some(entry) = self
            .entry_index
            .get(&key)
            .and_then(|index| self.entries.get(*index))
        else {
            return match self.fallback_for(entry_path) {
                Some(archive) => archive.read_entry_range(entry_path, offset, max_len),
                None => Err(Source2Error::EntryNotFound(entry_path.to_string())),
            };
        };
        let preload_len = entry.preload.len() as u64;
        let size = preload_len + u64::from(entry.entry_length);
        let start = offset.min(size);
        let end = start.saturating_add(max_len).min(size);
        let mut bytes = Vec::with_capacity((end - start) as usize);
        if start < preload_len {
            bytes.extend_from_slice(&entry.preload[start as usize..end.min(preload_len) as usize]);
        }
        if end > preload_len {
            let payload_start = start.max(preload_len) - preload_len;
            let (mut file, base) = self.open_payload(entry)?;
            file.seek(SeekFrom::Start(base + payload_start))?;
            let prefix = bytes.len();
            bytes.resize(prefix + (end - preload_len - payload_start) as usize, 0);
            file.read_exact(&mut bytes[prefix..])?;
        }
        Ok((bytes, size))
    }

    /// Read the bytes of one already-resolved entry, pulling from inline data or
    /// the matching `_NNN.vpk` companion archive.
    fn read_entry(&self, entry: &EntryInfo) -> Result<Vec<u8>> {
        let mut bytes = entry.preload.clone();
        if entry.entry_length == 0 {
            return Ok(bytes);
        }
        let (mut file, start) = self.open_payload(entry)?;
        file.seek(SeekFrom::Start(start))?;
        let prefix = bytes.len();
        bytes.resize(prefix + entry.entry_length as usize, 0);
        file.read_exact(&mut bytes[prefix..])?;
        Ok(bytes)
    }

    /// The file holding an entry's payload after its preload, inline data or
    /// the matching `_NNN.vpk` companion, and the payload's offset in it,
    /// checked to fit the file.
    fn open_payload(&self, entry: &EntryInfo) -> Result<(fs::File, u64)> {
        if entry.archive_index == 0x7fff {
            if self.inline_data_length.is_some_and(|length| {
                u64::from(entry.entry_offset) + u64::from(entry.entry_length) > u64::from(length)
            }) {
                return Err(Source2Error::Vpk(
                    "inline entry exceeds the VPK data section".into(),
                ));
            }
            let start = self.data_section_start as u64 + u64::from(entry.entry_offset);
            let file = fs::File::open(&self.path)?;
            let meta = file.metadata()?;
            if meta.is_dir() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::IsADirectory,
                    "VPK path is a directory",
                )
                .into());
            }
            if start + u64::from(entry.entry_length) > meta.len() {
                return Err(Source2Error::Vpk(
                    "inline entry exceeds the VPK file".into(),
                ));
            }
            return Ok((file, start));
        }

        let stem = self.path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        let base = stem.strip_suffix("_dir").unwrap_or(stem);
        let archive_name = format!("{base}_{:03}.vpk", entry.archive_index);
        let archive_file = fs::File::open(self.companion_dir.join(&archive_name))?;
        let meta = archive_file.metadata()?;
        if meta.is_dir() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::IsADirectory,
                "companion archive path is a directory",
            )
            .into());
        }
        if u64::from(entry.entry_offset) + u64::from(entry.entry_length) > meta.len() {
            return Err(Source2Error::Vpk(
                "entry exceeds its companion archive".into(),
            ));
        }
        Ok((archive_file, u64::from(entry.entry_offset)))
    }

    /// Read the bytes of one already-resolved entry, reusing a caller-owned
    /// pool of open payload files so batch extractions open each archive once.
    fn read_entry_cached(
        &self,
        entry: &EntryInfo,
        open_files: &mut HashMap<u16, (fs::File, u64)>,
    ) -> Result<Vec<u8>> {
        let mut bytes = entry.preload.clone();
        if entry.entry_length == 0 {
            return Ok(bytes);
        }
        let (file, file_len, start) = self.payload_handle(entry, open_files)?;
        if start + u64::from(entry.entry_length) > file_len {
            let msg = if entry.archive_index == 0x7fff {
                "inline entry exceeds the VPK file"
            } else {
                "entry exceeds its companion archive"
            };
            return Err(Source2Error::Vpk(msg.into()));
        }
        file.seek(SeekFrom::Start(start))?;
        let prefix = bytes.len();
        bytes.resize(prefix + entry.entry_length as usize, 0);
        file.read_exact(&mut bytes[prefix..])?;
        Ok(bytes)
    }

    fn payload_handle<'a>(
        &self,
        entry: &EntryInfo,
        open_files: &'a mut HashMap<u16, (fs::File, u64)>,
    ) -> Result<(&'a mut fs::File, u64, u64)> {
        const MAX_OPEN_ARCHIVE_FILES: usize = 32;

        if entry.archive_index == 0x7fff {
            if self.inline_data_length.is_some_and(|length| {
                u64::from(entry.entry_offset) + u64::from(entry.entry_length) > u64::from(length)
            }) {
                return Err(Source2Error::Vpk(
                    "inline entry exceeds the VPK data section".into(),
                ));
            }
            let start = self.data_section_start as u64 + u64::from(entry.entry_offset);
            if !open_files.contains_key(&0x7fff) {
                if open_files.len() >= MAX_OPEN_ARCHIVE_FILES {
                    open_files.clear();
                }
                let file = fs::File::open(&self.path)?;
                let meta = file.metadata()?;
                if meta.is_dir() {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::IsADirectory,
                        "VPK path is a directory",
                    )
                    .into());
                }
                open_files.insert(0x7fff, (file, meta.len()));
            }
            let (file, len) = open_files.get_mut(&0x7fff).expect("inserted above");
            return Ok((file, *len, start));
        }

        let start = u64::from(entry.entry_offset);
        if !open_files.contains_key(&entry.archive_index) {
            if open_files.len() >= MAX_OPEN_ARCHIVE_FILES {
                open_files.clear();
            }
            let stem = self.path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
            let base = stem.strip_suffix("_dir").unwrap_or(stem);
            let archive_name = format!("{base}_{:03}.vpk", entry.archive_index);
            let file = fs::File::open(self.companion_dir.join(&archive_name))?;
            let meta = file.metadata()?;
            if meta.is_dir() {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::IsADirectory,
                    "companion archive path is a directory",
                )
                .into());
            }
            open_files.insert(entry.archive_index, (file, meta.len()));
        }
        let (file, len) = open_files
            .get_mut(&entry.archive_index)
            .expect("inserted above");
        Ok((file, *len, start))
    }

    /// Unpack every entry to `dest_dir`, preserving the VPK's internal directory
    /// layout. Returns the number of files written. Entries whose path would
    /// escape `dest_dir` (contain `..`, absolute/root components) are skipped.
    /// This only reads the source VPK; nothing is moved or removed.
    pub fn extract_all_to(&self, dest_dir: &Path) -> Result<usize> {
        let mut open_files = HashMap::new();
        let mut created_dirs = std::collections::HashSet::new();
        let mut written = 0usize;
        for entry in &self.entries {
            written += self.write_entry(entry, dest_dir, &mut open_files, &mut created_dirs)?;
        }
        Ok(written)
    }

    /// Unpack only the named entries to `dest_dir` (case-insensitive match),
    /// preserving their internal directory layout. Used to pull a single hero's
    /// assets out of the shared base-game pak without unpacking gigabytes.
    pub fn extract_entries_to(&self, dest_dir: &Path, entry_paths: &[String]) -> Result<usize> {
        let mut open_files = HashMap::new();
        let mut created_dirs = std::collections::HashSet::new();
        let mut written = 0usize;
        for entry_path in entry_paths {
            let key = entry_key(entry_path);
            if let Some(entry) = self
                .entry_index
                .get(&key)
                .and_then(|index| self.entries.get(*index))
            {
                written += self.write_entry(entry, dest_dir, &mut open_files, &mut created_dirs)?;
            }
        }
        Ok(written)
    }

    /// Write one entry's bytes under `dest_dir` at its sanitized relative path.
    /// Returns 1 if written, 0 if the path was rejected as unsafe.
    fn write_entry(
        &self,
        entry: &EntryInfo,
        dest_dir: &Path,
        open_files: &mut HashMap<u16, (fs::File, u64)>,
        created_dirs: &mut std::collections::HashSet<PathBuf>,
    ) -> Result<usize> {
        let Some(rel) = sanitize_relative(&entry.full_path) else {
            return Ok(0);
        };
        let out_path = dest_dir.join(&rel);
        let data = self.read_entry_cached(entry, open_files)?;
        if let Some(parent) = out_path.parent()
            && !created_dirs.contains(parent)
        {
            fs::create_dir_all(parent)?;
            created_dirs.insert(parent.to_path_buf());
        }
        fs::write(&out_path, &data)?;
        Ok(1)
    }
}

/// The key an entry is looked up by: forward slashes, ASCII lowercase, as the
/// game matches VPK paths.
pub fn entry_key(entry_path: &str) -> String {
    entry_path.replace('\\', "/").to_ascii_lowercase()
}

/// Normalize resource separators, rejecting empty, dot, parent, drive, stream,
/// control-character, Windows device-name and trailing-dot/space segments on every platform.
pub fn normalize_resource_path(entry_path: &str) -> Option<String> {
    let normalized = entry_path.replace('\\', "/");
    for segment in normalized.split('/') {
        let stem = segment
            .split('.')
            .next()
            .unwrap_or(segment)
            .trim_end_matches(' ');
        let device = stem.eq_ignore_ascii_case("con")
            || stem.eq_ignore_ascii_case("prn")
            || stem.eq_ignore_ascii_case("aux")
            || stem.eq_ignore_ascii_case("nul")
            // Windows also reserves the superscript digits ¹ ² ³ after COM and LPT.
            || stem
                .get(..3)
                .zip(stem.get(3..))
                .is_some_and(|(prefix, digit)| {
                    (prefix.eq_ignore_ascii_case("com") || prefix.eq_ignore_ascii_case("lpt"))
                        && matches!(
                            digit,
                            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                        )
                });
        if matches!(segment, "" | "." | "..")
            || segment.ends_with(['.', ' '])
            || segment.contains(':')
            || segment.chars().any(char::is_control)
            || device
        {
            return None;
        }
    }
    Some(normalized)
}

fn sanitize_relative(entry_path: &str) -> Option<PathBuf> {
    normalize_resource_path(entry_path).map(PathBuf::from)
}

#[cfg(test)]
#[path = "resource_path_tests.rs"]
mod resource_path_tests;

/// Read the raw bytes of a single entry inside a VPK, resolving inline data and
/// companion `_NNN.vpk` archives. Mirrors the game's VPK v2 layout.
pub fn extract_entry(vpk_path: &Path, entry_path: &str) -> Result<Vec<u8>> {
    VpkArchive::open(vpk_path)?.extract_entry(entry_path)
}

/// List every entry path in a VPK (used to resolve the actual texture path when
/// the caller only knows a filename).
pub fn list_entries(vpk_path: &Path) -> Result<Vec<String>> {
    Ok(VpkArchive::open(vpk_path)?.list_entries())
}

/// Unpack an entire VPK into `dest_dir`, preserving its directory layout.
/// Read-only with respect to the source VPK. Returns the file count written.
pub fn extract_all(vpk_path: &Path, dest_dir: &Path) -> Result<usize> {
    VpkArchive::open(vpk_path)?.extract_all_to(dest_dir)
}

/// Unpack only the named entries from a VPK into `dest_dir`. Read-only with
/// respect to the source VPK. Returns the file count written.
pub fn extract_entries(vpk_path: &Path, dest_dir: &Path, entry_paths: &[String]) -> Result<usize> {
    VpkArchive::open(vpk_path)?.extract_entries_to(dest_dir, entry_paths)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inline_vpk(preload: &[u8], data: &[u8]) -> Vec<u8> {
        let mut tree = Vec::new();
        tree.extend_from_slice(b"txt\0folder\0sample\0");
        tree.extend_from_slice(&0u32.to_le_bytes());
        tree.extend_from_slice(&u16::try_from(preload.len()).unwrap().to_le_bytes());
        tree.extend_from_slice(&0x7fffu16.to_le_bytes());
        tree.extend_from_slice(&0u32.to_le_bytes());
        tree.extend_from_slice(&u32::try_from(data.len()).unwrap().to_le_bytes());
        tree.extend_from_slice(&0xffffu16.to_le_bytes());
        tree.extend_from_slice(preload);
        tree.extend_from_slice(b"\0\0\0");

        let mut bytes = Vec::new();
        bytes.extend_from_slice(&VPK_SIGNATURE.to_le_bytes());
        bytes.extend_from_slice(&1u32.to_le_bytes());
        bytes.extend_from_slice(&u32::try_from(tree.len()).unwrap().to_le_bytes());
        bytes.extend_from_slice(&tree);
        bytes.extend_from_slice(data);
        bytes
    }

    fn scratch_dir(label: &str) -> PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|since_epoch| since_epoch.as_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!("s2m-{label}-{unique}"));
        fs::create_dir_all(&dir).expect("create scratch dir");
        dir
    }

    #[test]
    fn sanitize_relative_rejects_drive_letters_anywhere() {
        assert_eq!(sanitize_relative("C:/evil.dll"), None);
        assert_eq!(sanitize_relative("x/C:/evil.dll"), None);
        assert_eq!(sanitize_relative("x\\D:\\evil.dll"), None);
        assert_eq!(sanitize_relative("../evil.dll"), None);
        assert_eq!(
            sanitize_relative("models/hero.vmdl_c"),
            Some(PathBuf::from("models").join("hero.vmdl_c"))
        );
    }

    #[test]
    fn preview_limits_include_preloads_and_apply_before_reading_companions() {
        let dir = scratch_dir("preview-limit");
        let path = dir.join("pak01_dir.vpk");
        fs::write(&path, inline_vpk(b"prefix", b"payload")).unwrap();
        let archive = VpkArchive::open(&path).unwrap();
        assert!(
            archive
                .extract_entry_limited("folder/sample.txt", 12)
                .is_err()
        );
        assert_eq!(
            archive
                .extract_entry_limited("FOLDER/SAMPLE.TXT", 13)
                .unwrap(),
            b"prefixpayload"
        );
        let mut bytes = inline_vpk(b"prefix", b"payload");
        let index_offset = 12 + b"txt\0folder\0sample\0".len() + 6;
        bytes[index_offset..index_offset + 2].copy_from_slice(&0u16.to_le_bytes());
        fs::write(&path, bytes).unwrap();
        let archive = VpkArchive::open(&path).unwrap();
        let error = archive
            .extract_entry_limited("folder/sample.txt", 12)
            .unwrap_err();
        assert!(error.to_string().contains("preview byte limit"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn layered_archive_prefers_mod_and_resolves_missing_entries_from_base() {
        let dir = scratch_dir("fallback");
        let base_path = dir.join("base.vpk");
        let mod_path = dir.join("mod.vpk");
        fs::write(&base_path, inline_vpk(b"", b"base")).unwrap();
        fs::write(&mod_path, inline_vpk(b"", b"mod")).unwrap();
        let base = Arc::new(VpkArchive::open(&base_path).unwrap());
        let archive = VpkArchive::open(&mod_path)
            .unwrap()
            .with_fallbacks(vec![base.clone()]);
        assert_eq!(archive.extract_entry("folder\\sample.txt").unwrap(), b"mod");
        let mut empty = VpkArchive::open(&mod_path)
            .unwrap()
            .with_fallbacks(vec![base]);
        empty.entry_index.clear();
        assert!(empty.contains_entry("folder/sample.txt"));
        assert_eq!(empty.extract_entry("folder/sample.txt").unwrap(), b"base");
        assert!(empty.extract_entry("folder/missing.txt").is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn companion_dir_defaults_to_the_vpk_s_own_directory() {
        let dir = scratch_dir("own");
        let vpk = dir.join("pak01_dir.vpk");
        assert_eq!(companion_dir(&vpk), dir);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn origin_sidecar_redirects_companion_lookups() {
        let staged = scratch_dir("staged");
        let origin = scratch_dir("origin");
        let vpk = staged.join("pak01_dir.vpk");

        fs::write(
            origin_sidecar_path(&vpk),
            origin.to_string_lossy().as_bytes(),
        )
        .expect("write sidecar");

        assert_eq!(companion_dir(&vpk), origin);
        let _ = fs::remove_dir_all(&staged);
        let _ = fs::remove_dir_all(&origin);
    }

    #[test]
    fn stale_origin_sidecar_falls_back_to_the_vpk_s_own_directory() {
        let staged = scratch_dir("stale");
        let vpk = staged.join("pak01_dir.vpk");
        fs::write(origin_sidecar_path(&vpk), b"C:/gone/citadel").expect("write sidecar");

        assert_eq!(companion_dir(&vpk), staged);
        let _ = fs::remove_dir_all(&staged);
    }

    #[test]
    fn open_in_place_reads_companions_beside_the_vpk_despite_a_sidecar() {
        let game = scratch_dir("in-place");
        let elsewhere = scratch_dir("in-place-origin");
        let vpk = game.join("pak01_dir.vpk");
        let mut bytes = inline_vpk(b"", b"game");
        let index_offset = 12 + b"txt\0folder\0sample\0".len() + 6;
        bytes[index_offset..index_offset + 2].copy_from_slice(&0u16.to_le_bytes());
        fs::write(&vpk, bytes).unwrap();
        fs::write(game.join("pak01_000.vpk"), b"game").unwrap();
        fs::write(elsewhere.join("pak01_000.vpk"), b"else").unwrap();
        fs::write(
            origin_sidecar_path(&vpk),
            elsewhere.to_string_lossy().as_bytes(),
        )
        .unwrap();

        let followed = VpkArchive::open(&vpk).unwrap();
        assert_eq!(
            followed.extract_entry("folder/sample.txt").unwrap(),
            b"else"
        );
        let pinned = VpkArchive::open_in_place(&vpk).unwrap();
        assert_eq!(pinned.extract_entry("folder/sample.txt").unwrap(), b"game");
        let _ = fs::remove_dir_all(&game);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    #[test]
    fn range_reads_span_the_preload_and_the_payload() {
        let dir = scratch_dir("range");
        let path = dir.join("pak01_dir.vpk");
        fs::write(&path, inline_vpk(b"prefix", b"payload")).unwrap();
        let archive = VpkArchive::open(&path).unwrap();
        let range = |offset, len| {
            archive
                .read_entry_range("folder/sample.txt", offset, len)
                .unwrap()
        };
        assert_eq!(range(0, 3), (b"pre".to_vec(), 13));
        assert_eq!(range(4, 5), (b"ixpay".to_vec(), 13));
        assert_eq!(range(8, 99), (b"yload".to_vec(), 13));
        assert_eq!(range(99, 4), (Vec::new(), 13));
        assert!(matches!(
            archive.read_entry_range("folder/missing.txt", 0, 1),
            Err(Source2Error::EntryNotFound(_))
        ));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn origin_sidecar_path_appends_to_the_full_file_name() {
        let sidecar = origin_sidecar_path(Path::new("/tmp/staged/pak01_dir.vpk"));
        assert_eq!(
            sidecar.file_name().and_then(|name| name.to_str()),
            Some("pak01_dir.vpk.origin"),
        );
    }

    #[test]
    fn directory_only_open_preserves_entries_and_preload_metadata() {
        let dir = scratch_dir("directory-only");
        let ordinary_path = dir.join("ordinary_dir.vpk");
        fs::write(&ordinary_path, inline_vpk(&[], b"payload")).expect("write ordinary VPK");
        let ordinary = VpkArchive::open(&ordinary_path).expect("open ordinary VPK");
        assert_eq!(ordinary.list_entries(), vec!["folder/sample.txt"]);
        assert!(!ordinary.has_preload_bytes("FOLDER\\SAMPLE.TXT"));
        assert_eq!(
            ordinary.extract_entry("folder/sample.txt").unwrap(),
            b"payload"
        );

        let preload_path = dir.join("preload_dir.vpk");
        fs::write(&preload_path, inline_vpk(b"prefix", b"payload")).expect("write preload VPK");
        let preload = VpkArchive::open(&preload_path).expect("open preload VPK");
        assert!(preload.has_preload_bytes("folder/sample.txt"));
        assert_eq!(
            preload.extract_entry("folder/sample.txt").unwrap(),
            b"prefixpayload"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_preload_only_and_companion_entries_without_losing_the_prefix() {
        let dir = scratch_dir("preload");
        let vpk = dir.join("pak01_dir.vpk");
        fs::write(&vpk, inline_vpk(b"prefix", b"")).unwrap();
        assert_eq!(
            VpkArchive::open(&vpk)
                .unwrap()
                .extract_entry("folder/sample.txt")
                .unwrap(),
            b"prefix"
        );
        let mut bytes = inline_vpk(b"prefix", b"payload");
        let index_offset = 12 + b"txt\0folder\0sample\0".len() + 6;
        bytes[index_offset..index_offset + 2].copy_from_slice(&0u16.to_le_bytes());
        bytes.truncate(bytes.len() - b"payload".len());
        fs::write(&vpk, bytes).unwrap();
        fs::write(dir.join("pak01_000.vpk"), b"payload").unwrap();
        assert_eq!(
            VpkArchive::open(&vpk)
                .unwrap()
                .extract_entry("folder/sample.txt")
                .unwrap(),
            b"prefixpayload"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn validates_versions_and_payload_extents() {
        let dir = scratch_dir("invalid");
        let vpk = dir.join("pak01_dir.vpk");
        let mut bytes = inline_vpk(b"", b"payload");
        bytes[4..8].copy_from_slice(&3u32.to_le_bytes());
        fs::write(&vpk, &bytes).unwrap();
        assert!(VpkArchive::open(&vpk).is_err());
        bytes[4..8].copy_from_slice(&1u32.to_le_bytes());
        bytes.pop();
        fs::write(&vpk, &bytes).unwrap();
        assert!(
            VpkArchive::open(&vpk)
                .unwrap()
                .extract_entry("folder/sample.txt")
                .is_err()
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn extracts_v2_preloads_and_refuses_directory_or_data_section_overruns() {
        let dir = scratch_dir("v2-preload");
        let path = dir.join("pak01_dir.vpk");
        let v1 = inline_vpk(b"prefix", b"payload");
        let mut v2 = v1[..12].to_vec();
        v2[4..8].copy_from_slice(&2u32.to_le_bytes());
        v2.extend_from_slice(&7u32.to_le_bytes());
        v2.extend_from_slice(&[0; 12]);
        v2.extend_from_slice(&v1[12..]);
        fs::write(&path, &v2).unwrap();
        assert_eq!(
            VpkArchive::open(&path)
                .unwrap()
                .extract_entry("folder/sample.txt")
                .unwrap(),
            b"prefixpayload"
        );
        v2[12..16].copy_from_slice(&0u32.to_le_bytes());
        fs::write(&path, &v2).unwrap();
        assert!(
            VpkArchive::open(&path)
                .unwrap()
                .extract_entry("folder/sample.txt")
                .is_err()
        );
        v2[8..12].copy_from_slice(&u32::MAX.to_le_bytes());
        fs::write(&path, &v2).unwrap();
        assert!(VpkArchive::open(&path).is_err());
        let mut truncated_tree = v1;
        let tree_length = u32::from_le_bytes(truncated_tree[8..12].try_into().unwrap());
        truncated_tree[8..12].copy_from_slice(&(tree_length - 1).to_le_bytes());
        fs::write(&path, &truncated_tree).unwrap();
        assert!(VpkArchive::open(&path).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
