use crate::errors::Error;
use log;
use std::collections::HashMap;
use std::fs;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

/// How far an archive may expand. Archives come from remote sites, so a small
/// one must not be able to fill the disk. Popular GameBanana mods expand about
/// 3x and at most 26x, while a zip bomb expands thousands of times.
const MAX_EXPANSION_RATIO: u64 = 100;
/// Small archives always get this much, so a tiny mod that compresses well
/// never trips the ratio.
const MIN_EXTRACTED_BYTES: u64 = 256 * 1024 * 1024;
const MAX_EXTRACTED_BYTES: u64 = 16 * 1024 * 1024 * 1024;
/// `unrar` holds a whole file in memory. No VPK can address more than this.
/// On Windows it also holds the file's NTFS streams. The file's header doesn't
/// count those, so this limit doesn't cover them.
const MAX_RAR_FILE_BYTES: u64 = 4 * 1024 * 1024 * 1024;

pub(super) fn extraction_budget(archive_size: u64) -> u64 {
  archive_size
    .saturating_mul(MAX_EXPANSION_RATIO)
    .clamp(MIN_EXTRACTED_BYTES, MAX_EXTRACTED_BYTES)
}

pub(super) fn too_large() -> std::io::Error {
  std::io::Error::other("Archive expands beyond the extraction size limit")
}

/// Counts bytes against the archive's budget as they are written, so the
/// limit holds whatever sizes the archive's headers claim.
struct Budgeted<'a, R> {
  inner: R,
  remaining: &'a mut u64,
}

impl<R: Read> Read for Budgeted<'_, R> {
  fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
    let read = self.inner.read(buf)?;
    *self.remaining = self
      .remaining
      .checked_sub(read as u64)
      .ok_or_else(too_large)?;
    Ok(read)
  }
}

/// Handles extraction of different archive formats
pub struct ArchiveExtractor;

impl ArchiveExtractor {
  pub fn new() -> Self {
    Self
  }

  /// Extract archive based on file extension
  pub fn extract_archive(&self, archive_path: &Path, output_dir: &Path) -> Result<(), Error> {
    log::info!("Extracting archive: {archive_path:?} to {output_dir:?}");

    // `sanitize_path` canonicalizes the output directory, so it has to exist before the
    // first entry is resolved.
    fs::create_dir_all(output_dir)?;

    let budget = extraction_budget(fs::metadata(archive_path)?.len());

    match archive_path.extension().and_then(|e| e.to_str()) {
      Some("zip") => self.extract_zip(archive_path, output_dir, budget),
      Some("rar") => self.extract_rar(archive_path, output_dir, budget),
      Some("7z") => self.extract_7z(archive_path, output_dir, budget),
      Some(ext) => Err(Error::ModExtractionFailed(format!(
        "Unsupported archive format: {ext}"
      ))),
      None => Err(Error::ModExtractionFailed(
        "Could not determine archive format".to_string(),
      )),
    }?;

    self.validate_extracted_files(output_dir)
  }

  /// Extract a mod's archive and tidy its VPKs (see `paks::tidy`).
  pub fn extract_mod(&self, archive_path: &Path, output_dir: &Path) -> Result<(), Error> {
    self.extract_archive(archive_path, output_dir)?;
    crate::mod_manager::paks::tidy(output_dir)
  }

  /// Resolve an archive entry name into a path inside `output_dir`.
  fn sanitize_path(&self, entry_name: &str, output_dir: &Path) -> Result<PathBuf, Error> {
    let resolved = output_dir.join(relative_entry_path(entry_name)?);
    self.assert_within_directory(&resolved, output_dir)?;

    Ok(resolved)
  }

  /// Confirm `resolved` lands inside `output_dir`. A relative path can still escape when
  /// one of the directories it sits under is a symlink or junction.
  fn assert_within_directory(&self, resolved: &Path, output_dir: &Path) -> Result<(), Error> {
    let canonical_output = output_dir
      .canonicalize()
      .map_err(|_| Error::UnauthorizedPath("Unable to resolve output directory".to_string()))?;

    let existing_ancestor = resolved
      .ancestors()
      .find(|ancestor| ancestor.exists())
      .ok_or_else(|| {
        Error::UnauthorizedPath(format!("Unable to resolve path: {}", resolved.display()))
      })?;

    let canonical_ancestor = existing_ancestor.canonicalize().map_err(|_| {
      Error::UnauthorizedPath(format!(
        "Unable to resolve path: {}",
        existing_ancestor.display()
      ))
    })?;

    if !canonical_ancestor.starts_with(&canonical_output) {
      return Err(Error::UnauthorizedPath(format!(
        "Archive path '{}' would extract outside target directory",
        resolved.display()
      )));
    }

    Ok(())
  }

  /// Extract ZIP archive
  fn extract_zip(
    &self,
    archive_path: &Path,
    output_dir: &Path,
    mut remaining: u64,
  ) -> Result<(), Error> {
    let zip_file = File::open(archive_path)?;
    let mut archive = zip::ZipArchive::new(zip_file)?;

    for i in 0..archive.len() {
      let mut file = archive.by_index(i)?;
      let name = file.name()?.into_owned();

      // Sanitize the file path to prevent Zip Slip attacks
      let outpath = self.sanitize_path(&name, output_dir)?;

      if let Some(parent) = outpath.parent() {
        fs::create_dir_all(parent)?;
      }

      if !is_zip_directory(&name) {
        let mut outfile = fs::File::create(&outpath)?;
        let mut budgeted = Budgeted {
          inner: &mut file,
          remaining: &mut remaining,
        };
        std::io::copy(&mut budgeted, &mut outfile)?;
      }
    }

    log::info!("Successfully extracted ZIP archive");
    Ok(())
  }

  /// Extract RAR archive
  fn extract_rar(
    &self,
    archive_path: &Path,
    output_dir: &Path,
    mut remaining: u64,
  ) -> Result<(), Error> {
    let mut archive =
      unrar::Archive::new(archive_path.to_string_lossy().as_ref()).open_for_processing()?;

    while let Some(header) = archive.read_header()? {
      archive = if header.entry().is_file() {
        let name = header.entry().filename.to_string_lossy().into_owned();
        let size = header.entry().unpacked_size;
        let has_link_attributes = has_link_attributes(header.entry().file_attr);
        if size > remaining.min(MAX_RAR_FILE_BYTES) {
          return Err(too_large().into());
        }
        let destination = self.sanitize_path(&name, output_dir)?;

        // `extract_to` also writes the links and NTFS streams an archive
        // describes, at paths `sanitize_path` never sees. `read` writes
        // nothing, leaves links empty and adds stream bytes after the file's.
        let (mut data, next) = header.read()?;
        remaining = remaining
          .checked_sub(data.len() as u64)
          .ok_or_else(too_large)?;
        if (data.len() as u64) < size || (data.is_empty() && has_link_attributes) {
          return Err(Error::ModExtractionFailed(format!(
            "'{name}' is incomplete or stored as a link. Extract the archive with another program, then add the files."
          )));
        }
        data.truncate(size as usize);

        if let Some(parent) = destination.parent() {
          fs::create_dir_all(parent)?;
        }
        let mut file = File::create(&destination)?;
        // Windows opens a device instead of a file for names such as `NUL`.
        if !file.metadata().is_ok_and(|metadata| metadata.is_file()) {
          return Err(Error::UnauthorizedPath(format!(
            "Archive contains a reserved file name: {name}"
          )));
        }
        file.write_all(&data)?;

        next
      } else {
        header.skip()?
      };
    }

    log::info!("Successfully extracted RAR archive");
    Ok(())
  }

  /// Extract 7Z archive
  fn extract_7z(
    &self,
    archive_path: &Path,
    output_dir: &Path,
    mut remaining: u64,
  ) -> Result<(), Error> {
    let mut reader =
      sevenz_rust2::ArchiveReader::open(archive_path, sevenz_rust2::Password::empty())
        .map_err(|e| Error::ModExtractionFailed(e.to_string()))?;

    // The header lists every entry, so the archive is rejected before anything is written.
    // Checking afterwards cannot work: an escaped file is not under output_dir. Resolving
    // here also keeps `UnauthorizedPath` intact, which extraction errors cannot carry.
    let destinations = reader
      .archive()
      .files
      .iter()
      .map(|entry| {
        Ok((
          entry.name().to_string(),
          self.sanitize_path(entry.name(), output_dir)?,
        ))
      })
      .collect::<Result<HashMap<_, _>, Error>>()?;

    // Write to the path we resolved rather than the one the library computes.
    reader
      .for_each_entries(|entry, reader| {
        let destination = destinations.get(entry.name()).ok_or_else(|| {
          sevenz_rust2::Error::Other("entry is missing from the archive header".into())
        })?;

        let mut budgeted = Budgeted {
          inner: reader,
          remaining: &mut remaining,
        };
        sevenz_rust2::default_entry_extract_fn(entry, &mut budgeted, destination)
      })
      .map_err(|e| Error::ModExtractionFailed(e.to_string()))?;

    log::info!("Successfully extracted 7Z archive");
    Ok(())
  }

  /// Validate that all extracted files are within the expected output directory. Entry names
  /// are already checked before each write, so this only catches links an extraction library
  /// creates on its own, which none does today. It runs for every format so a format added
  /// later is covered by default.
  fn validate_extracted_files(&self, output_dir: &Path) -> Result<(), Error> {
    let canonical_output = output_dir
      .canonicalize()
      .map_err(|_| Error::UnauthorizedPath("Unable to resolve output directory".to_string()))?;

    self.validate_directory_recursive(output_dir, &canonical_output)?;
    Ok(())
  }

  /// Recursively validate that all files in a directory are within the allowed path
  fn validate_directory_recursive(&self, dir: &Path, allowed_root: &Path) -> Result<(), Error> {
    for entry in std::fs::read_dir(dir)? {
      let entry = entry?;
      let path = entry.path();

      let canonical_path = path.canonicalize().map_err(|_| {
        Error::UnauthorizedPath(format!("Unable to resolve path: {}", path.display()))
      })?;

      if !canonical_path.starts_with(allowed_root) {
        return Err(Error::UnauthorizedPath(format!(
          "File '{}' is outside the allowed extraction directory",
          canonical_path.display()
        )));
      }

      // `file_type` does not follow links, so a link cannot send this walk into a cycle.
      if entry.file_type()?.is_dir() {
        self.validate_directory_recursive(&path, allowed_root)?;
      }
    }
    Ok(())
  }

  /// Check if a file is a supported archive format
  pub fn is_supported_archive(&self, path: &Path) -> bool {
    matches!(
      path.extension().and_then(|e| e.to_str()),
      Some("zip") | Some("rar") | Some("7z")
    )
  }
}

/// Interpret an archive entry name as a relative path built only from plain file and
/// directory names. Backslashes count as separators on every platform, so a Windows-authored
/// archive is validated the same way on Linux and macOS.
pub(super) fn relative_entry_path(entry_name: &str) -> Result<PathBuf, Error> {
  let normalized = entry_name.replace('\\', "/");
  let mut relative = PathBuf::new();

  for component in Path::new(&normalized).components() {
    match component {
      // `C:` only parses as a prefix in leading position, and pushing it would discard
      // everything already in the buffer, so reject a drive letter wherever it appears.
      Component::Normal(part) if starts_with_drive_letter(part.to_string_lossy().as_ref()) => {
        return Err(Error::UnauthorizedPath(format!(
          "Archive contains an absolute path: {entry_name}"
        )));
      }
      Component::Normal(part) => relative.push(part),
      Component::CurDir => {}
      Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
        return Err(Error::UnauthorizedPath(format!(
          "Archive contains unsafe path: {entry_name}"
        )));
      }
    }
  }

  if relative.as_os_str().is_empty() {
    return Err(Error::UnauthorizedPath(format!(
      "Archive contains an entry without a usable name: {entry_name}"
    )));
  }

  Ok(relative)
}

/// Zip marks a directory entry only by its trailing slash.
pub(super) fn is_zip_directory(entry_name: &str) -> bool {
  entry_name.ends_with('/')
}

/// Whether a RAR entry's attributes mark a link, which can declare no data and
/// otherwise look like an empty file. They are a Unix mode or Windows flags, and
/// `unrar` doesn't say which.
fn has_link_attributes(attributes: u32) -> bool {
  const UNIX_FILE_TYPE: u32 = 0xF000;
  const UNIX_REGULAR_FILE: u32 = 0x8000;
  const UNIX_SYMLINK: u32 = 0xA000;
  const WINDOWS_REPARSE_POINT: u32 = 0x400;

  match attributes & UNIX_FILE_TYPE {
    UNIX_SYMLINK => true,
    // The reparse point flag is the setgid bit in a Unix mode.
    UNIX_REGULAR_FILE => false,
    _ => attributes & WINDOWS_REPARSE_POINT != 0,
  }
}

/// Whether `component` starts with a Windows drive specifier such as `C:`.
fn starts_with_drive_letter(component: &str) -> bool {
  let bytes = component.as_bytes();
  bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

impl Default for ArchiveExtractor {
  fn default() -> Self {
    Self::new()
  }
}

#[cfg(test)]
mod tests {
  use super::{ArchiveExtractor, MIN_EXTRACTED_BYTES, relative_entry_path};
  use crate::errors::Error;
  use std::io::Write;
  use std::path::{Path, PathBuf};

  fn assert_rejected(entry_name: &str) {
    match relative_entry_path(entry_name) {
      Err(Error::UnauthorizedPath(_)) => {}
      Err(other) => panic!("expected '{entry_name}' to be an unauthorized path, got {other:?}"),
      Ok(path) => panic!("expected '{entry_name}' to be rejected, resolved to {path:?}"),
    }
  }

  fn assert_resolves_to(entry_name: &str, expected: &str) {
    let resolved = relative_entry_path(entry_name)
      .unwrap_or_else(|e| panic!("expected '{entry_name}' to be accepted, got {e:?}"));

    assert_eq!(resolved, expected.split('/').collect::<PathBuf>());
  }

  fn assert_extraction_rejected(archive_path: &Path, output_dir: &Path) {
    let result = ArchiveExtractor::new().extract_archive(archive_path, output_dir);

    assert!(
      matches!(result, Err(Error::UnauthorizedPath(_))),
      "expected an unauthorized path error, got {result:?}"
    );
  }

  #[test]
  fn rejects_relative_traversal() {
    assert_rejected("../evil.txt");
    assert_rejected("../../evil.txt");
    assert_rejected("mods/../../evil.txt");
  }

  #[test]
  fn rejects_windows_style_traversal_on_every_platform() {
    assert_rejected("..\\evil.txt");
    assert_rejected("..\\..\\..\\evil.txt");
    assert_rejected("mods\\..\\..\\evil.txt");
  }

  #[test]
  fn rejects_absolute_paths() {
    assert_rejected("/etc/passwd");
    assert_rejected("\\Windows\\System32\\evil.dll");
    assert_rejected(
      "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Deadlock\\game\\bin\\win64\\deadlock.exe",
    );
    assert_rejected("C:evil.exe");
  }

  /// `Path::components` only reports a drive letter as a prefix in leading position, and
  /// `PathBuf::push` would then discard the output directory it is joined onto.
  #[test]
  fn rejects_drive_letters_in_any_position() {
    assert_rejected("mods/C:evil.exe");
    assert_rejected("mods/C:/Windows/System32/evil.dll");
    assert_rejected("mods\\nested\\D:evil.exe");
  }

  #[test]
  fn rejects_entries_without_a_usable_name() {
    assert_rejected("");
    assert_rejected(".");
    assert_rejected("./");
  }

  #[test]
  fn accepts_ordinary_entries() {
    assert_resolves_to("skin.vpk", "skin.vpk");
    assert_resolves_to("mods/skin.vpk", "mods/skin.vpk");
    assert_resolves_to("mods\\nested\\skin.vpk", "mods/nested/skin.vpk");
    assert_resolves_to("./mods/skin.vpk", "mods/skin.vpk");
  }

  #[test]
  fn accepts_names_that_merely_contain_dots() {
    assert_resolves_to("my..skin.vpk", "my..skin.vpk");
    assert_resolves_to("v1.2..3/skin.vpk", "v1.2..3/skin.vpk");
  }

  fn write_seven_zip(archive_path: &Path, entries: &[(&str, &[u8])]) {
    let mut writer = sevenz_rust2::ArchiveWriter::create(archive_path).unwrap();

    for (name, contents) in entries {
      writer
        .push_archive_entry(
          sevenz_rust2::ArchiveEntry::new_file(name),
          Some(std::io::Cursor::new(contents.to_vec())),
        )
        .unwrap();
    }

    writer.finish().unwrap();
  }

  fn write_zip(archive_path: &Path, entries: &[(&str, &[u8])]) {
    let mut writer = zip::ZipWriter::new(std::fs::File::create(archive_path).unwrap());

    for (name, contents) in entries {
      writer
        .start_file(*name, zip::write::SimpleFileOptions::default())
        .unwrap();
      writer.write_all(contents).unwrap();
    }

    writer.finish().unwrap();
  }

  /// One RAR5 block. Every number in it stays below 128, so each
  /// variable-length integer fits in one byte.
  fn rar_block(kind: u8, fields: &[u8], extra: &[u8], data: &[u8]) -> Vec<u8> {
    const HAS_EXTRA_AND_DATA: u8 = 3;
    let sizes = [extra.len() as u8, data.len() as u8];
    let body = [&[kind, HAS_EXTRA_AND_DATA], &sizes[..], fields, extra].concat();
    let header = [&[body.len() as u8], &body[..]].concat();
    let mut crc = flate2::Crc::new();
    crc.update(&header);
    [&crc.sum().to_le_bytes(), &header[..], data].concat()
  }

  /// An entry's attributes as a variable-length integer, then 0 and the system
  /// they come from: 0 for Windows, 1 for Unix.
  const WINDOWS_FILE: &[u8] = &[0x20, 0, 0];
  const WINDOWS_LINK: &[u8] = &[0xa0, 0x08, 0, 0];
  const UNIX_SETGID_FILE: &[u8] = &[0xa4, 0x8b, 0x02, 0, 1];
  const UNIX_LINK: &[u8] = &[0xff, 0xc3, 0x02, 0, 1];

  fn rar_file(name: &str, attributes: &[u8], contents: &[u8]) -> Vec<u8> {
    let (size, name_size) = (contents.len() as u8, [name.len() as u8]);
    let fields = [&[0, size], attributes, &name_size, name.as_bytes()];
    rar_block(2, &fields.concat(), &[], contents)
  }

  /// The NTFS stream record of the file before it.
  fn rar_stream(name: &str, contents: &[u8]) -> Vec<u8> {
    let fields = [&[0, contents.len() as u8, 0x20, 0, 0, 3], &b"STM"[..]];
    let record = [&[name.len() as u8 + 1, 7], name.as_bytes()];
    rar_block(3, &fields.concat(), &record.concat(), contents)
  }

  /// A link entry, which has no data of its own whatever size it declares.
  fn rar_link(link_type: u8, name: &str, target: &str, size: u8, attributes: &[u8]) -> Vec<u8> {
    let name_size = [name.len() as u8];
    let fields = [&[0, size], attributes, &name_size, name.as_bytes()];
    let target_size = target.len() as u8;
    let record = [
      &[target_size + 4, 5, link_type, 0, target_size],
      target.as_bytes(),
    ];
    rar_block(2, &fields.concat(), &record.concat(), &[])
  }

  fn write_rar(archive_path: &Path, entries: &[Vec<u8>]) {
    let start = rar_block(1, &[0], &[], &[]);
    let end = rar_block(5, &[0], &[], &[]);
    let archive = [b"Rar!\x1a\x07\x01\x00", &start[..], &entries.concat(), &end].concat();
    std::fs::write(archive_path, archive).unwrap();
  }

  /// A few hundred KB of zeros that expand past what the archive may unpack.
  #[test]
  fn stops_an_archive_that_expands_past_its_budget() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("bomb.zip");
    let output_dir = workspace.path().join("extracted");
    let zeros = vec![0; MIN_EXTRACTED_BYTES as usize + 1];
    write_zip(&archive_path, &[("bomb.vpk", &zeros)]);

    let result = ArchiveExtractor::new().extract_archive(&archive_path, &output_dir);

    assert!(result.is_err(), "expected the bomb to be refused");
    let written = std::fs::metadata(output_dir.join("bomb.vpk")).map_or(0, |m| m.len());
    assert!(written <= MIN_EXTRACTED_BYTES);
  }

  #[test]
  fn seven_zip_traversal_entry_is_not_written_to_disk() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("malicious.7z");
    let output_dir = workspace.path().join("nested").join("extracted");

    write_seven_zip(&archive_path, &[("../../escaped.txt", b"payload")]);
    assert_extraction_rejected(&archive_path, &output_dir);

    assert!(
      !workspace.path().join("escaped.txt").exists(),
      "traversal entry escaped the output directory"
    );
  }

  #[test]
  fn seven_zip_absolute_entry_is_not_written_to_disk() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("malicious.7z");
    let output_dir = workspace.path().join("extracted");
    let escape_target = workspace.path().join("absolute.txt");

    write_seven_zip(
      &archive_path,
      &[(escape_target.to_string_lossy().as_ref(), b"payload")],
    );
    assert_extraction_rejected(&archive_path, &output_dir);

    assert!(
      !escape_target.exists(),
      "absolute entry escaped the output directory"
    );
  }

  #[test]
  fn seven_zip_ordinary_entries_still_extract() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("mod.7z");
    let output_dir = workspace.path().join("extracted");

    write_seven_zip(
      &archive_path,
      &[
        ("pak01_dir.vpk", b"vpk contents"),
        ("nested/readme.txt", b"read me"),
      ],
    );

    ArchiveExtractor::new()
      .extract_archive(&archive_path, &output_dir)
      .unwrap();

    assert_eq!(
      std::fs::read(output_dir.join("pak01_dir.vpk")).unwrap(),
      b"vpk contents"
    );
    assert_eq!(
      std::fs::read(output_dir.join("nested").join("readme.txt")).unwrap(),
      b"read me"
    );
  }

  #[test]
  fn rar_ordinary_entries_still_extract() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("mod.rar");
    let output_dir = workspace.path().join("extracted");

    write_rar(
      &archive_path,
      &[
        rar_file("pak01_dir.vpk", WINDOWS_FILE, b"vpk contents"),
        rar_file("nested/readme.txt", WINDOWS_FILE, b"read me"),
        rar_file("empty.txt", UNIX_SETGID_FILE, b""),
      ],
    );

    ArchiveExtractor::new()
      .extract_archive(&archive_path, &output_dir)
      .unwrap();

    assert_eq!(
      std::fs::read(output_dir.join("pak01_dir.vpk")).unwrap(),
      b"vpk contents"
    );
    assert_eq!(
      std::fs::read(output_dir.join("nested").join("readme.txt")).unwrap(),
      b"read me"
    );
    assert_eq!(std::fs::read(output_dir.join("empty.txt")).unwrap(), b"");
  }

  #[test]
  fn rar_stream_record_is_not_written_to_disk() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("mod.rar");
    let output_dir = workspace.path().join("extracted");

    write_rar(
      &archive_path,
      &[
        rar_file("pak01_dir.vpk", WINDOWS_FILE, b"vpk contents"),
        rar_stream(":note/../../outside.txt", b"plain text"),
      ],
    );

    ArchiveExtractor::new()
      .extract_archive(&archive_path, &output_dir)
      .unwrap();

    assert!(
      !workspace.path().join("outside.txt").exists(),
      "stream record was written outside the output directory"
    );
    assert_eq!(
      std::fs::read(output_dir.join("pak01_dir.vpk")).unwrap(),
      b"vpk contents"
    );
  }

  #[test]
  fn rar_links_are_refused() {
    let unix_symlink = rar_link(1, "pak02_dir.vpk", "pak01_dir.vpk", 0, UNIX_LINK);
    let windows_symlink = rar_link(2, "pak02_dir.vpk", "pak01_dir.vpk", 0, WINDOWS_LINK);
    let hard_link = rar_link(4, "pak02_dir.vpk", "pak01_dir.vpk", 12, WINDOWS_FILE);

    for link in [unix_symlink, windows_symlink, hard_link] {
      let workspace = tempfile::tempdir().unwrap();
      let archive_path = workspace.path().join("mod.rar");
      let output_dir = workspace.path().join("extracted");
      write_rar(
        &archive_path,
        &[
          rar_file("pak01_dir.vpk", WINDOWS_FILE, b"vpk contents"),
          link,
        ],
      );

      let result = ArchiveExtractor::new().extract_archive(&archive_path, &output_dir);

      assert!(
        matches!(result, Err(Error::ModExtractionFailed(_))),
        "expected the link to be refused, got {result:?}"
      );
      assert!(!output_dir.join("pak02_dir.vpk").exists());
    }
  }

  #[test]
  fn zip_traversal_entry_is_not_written_to_disk() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("malicious.zip");
    let output_dir = workspace.path().join("nested").join("extracted");

    write_zip(&archive_path, &[("../../escaped.txt", b"payload")]);
    assert_extraction_rejected(&archive_path, &output_dir);

    assert!(
      !workspace.path().join("escaped.txt").exists(),
      "traversal entry escaped the output directory"
    );
  }

  #[test]
  fn zip_ordinary_entries_still_extract() {
    let workspace = tempfile::tempdir().unwrap();
    let archive_path = workspace.path().join("mod.zip");
    let output_dir = workspace.path().join("extracted");

    write_zip(
      &archive_path,
      &[
        ("pak01_dir.vpk", b"vpk contents"),
        ("nested/readme.txt", b"read me"),
      ],
    );

    ArchiveExtractor::new()
      .extract_archive(&archive_path, &output_dir)
      .unwrap();

    assert_eq!(
      std::fs::read(output_dir.join("pak01_dir.vpk")).unwrap(),
      b"vpk contents"
    );
    assert_eq!(
      std::fs::read(output_dir.join("nested").join("readme.txt")).unwrap(),
      b"read me"
    );
  }

  /// A name made only of plain components still escapes when a directory it sits under is a
  /// link, which is the one thing `relative_entry_path` cannot see.
  #[cfg(unix)]
  #[test]
  fn rejects_entries_resolving_through_a_symlinked_directory() {
    let workspace = tempfile::tempdir().unwrap();
    let output_dir = workspace.path().join("extracted");
    std::fs::create_dir_all(&output_dir).unwrap();
    std::os::unix::fs::symlink(workspace.path(), output_dir.join("escape")).unwrap();

    let result = ArchiveExtractor::new().sanitize_path("escape/evil.txt", &output_dir);

    assert!(
      matches!(result, Err(Error::UnauthorizedPath(_))),
      "expected an unauthorized path error, got {result:?}"
    );
  }
}
