//! Maintenance utility for regenerating the embedded localization and VData
//! history index assets (`assets/localization-history.bin` and `assets/vdata-history.bin`).

use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fs;
use std::path::{Path, PathBuf};

use clap::{Parser, Subcommand};
use desktop_lib::encode_history_index;
use keyvalues_parser::Value;
use sha2::{Digest, Sha256};
use source2_model::vpk_extract::VpkArchive;
use vpkmanager::source2::kv3::{self, Value as Kv3Value};
use vpkmanager::source2::resource::Resource;

const PROTECTED_LOCALIZATION_PATHS: [&str; 2] = [
  "resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_english.txt",
  "resource/localization/citadel_heroes/citadel_heroes_english.txt",
];

type PocResult<T> = Result<T, Box<dyn Error>>;

#[derive(Parser)]
#[command(about = "Regenerate embedded localization and VData history index assets")]
struct Cli {
  #[command(subcommand)]
  command: Command,
}

#[derive(Subcommand)]
enum Command {
  /// Build a compact fingerprint index of past vanilla localization values.
  LocalizationHistoryIndex {
    /// Directory containing historical vanilla VPKs.
    #[arg(long)]
    vpk_dir: PathBuf,

    /// Output path for the binary fingerprint index.
    #[arg(long)]
    output: PathBuf,
  },

  /// Build a compact delta-encoded fingerprint index of past vanilla VData builds.
  VdataHistoryIndex {
    /// Directory containing historical `vNNNN.vpk` files.
    #[arg(long)]
    vpk_dir: PathBuf,

    /// Output path for the binary fingerprint index.
    #[arg(long)]
    output: PathBuf,
  },
}

fn main() -> PocResult<()> {
  let cli = Cli::parse();
  match cli.command {
    Command::LocalizationHistoryIndex { vpk_dir, output } => {
      build_localization_history_index(&vpk_dir, &output)?;
    }
    Command::VdataHistoryIndex { vpk_dir, output } => {
      build_vdata_history_index(&vpk_dir, &output)?;
    }
  }
  Ok(())
}

fn build_localization_history_index(vpk_dir: &Path, output: &Path) -> PocResult<()> {
  let mut vpk_paths = fs::read_dir(vpk_dir)?
    .filter_map(Result::ok)
    .map(|entry| entry.path())
    .filter(|path| path.extension().is_some_and(|extension| extension == "vpk"))
    .collect::<Vec<_>>();
  vpk_paths.sort();

  let mut fingerprints = BTreeSet::new();
  let mut scanned_files = 0usize;
  for vpk_path in &vpk_paths {
    let archive = VpkArchive::open(vpk_path)?;
    let entries = archive
      .list_entries()
      .into_iter()
      .map(|path| (normalized_path(&path), path))
      .collect::<BTreeMap<_, _>>();
    for file_path in PROTECTED_LOCALIZATION_PATHS {
      let Some(entry_path) = entries.get(file_path) else {
        continue;
      };
      let tokens = parse_localization_tokens(
        &archive.extract_entry(entry_path)?,
        &format!("{}:{entry_path}", vpk_path.display()),
      )?;
      scanned_files += 1;
      for (token, value) in tokens {
        fingerprints.insert(localization_fingerprint(file_path, &token, &value));
      }
    }
  }

  let mut encoded = Vec::with_capacity(12 + fingerprints.len() * 32);
  encoded.extend_from_slice(b"DMMLOC01");
  encoded.extend_from_slice(&u32::try_from(fingerprints.len())?.to_le_bytes());
  for fingerprint in &fingerprints {
    encoded.extend_from_slice(fingerprint);
  }
  if let Some(parent) = output.parent() {
    fs::create_dir_all(parent)?;
  }
  fs::write(output, encoded)?;
  println!(
    "Wrote {} fingerprints from {} files across {} VPKs",
    fingerprints.len(),
    scanned_files,
    vpk_paths.len()
  );
  Ok(())
}

fn build_vdata_history_index(vpk_dir: &Path, output: &Path) -> PocResult<()> {
  const TABLE_PATHS: [&str; 2] = ["scripts/abilities.vdata_c", "scripts/heroes.vdata_c"];
  let mut history_paths = fs::read_dir(vpk_dir)?
    .filter_map(Result::ok)
    .filter_map(|entry| {
      let path = entry.path();
      let version = path
        .file_stem()?
        .to_str()?
        .strip_prefix('v')?
        .parse::<u32>()
        .ok()?;
      (path.extension().is_some_and(|extension| extension == "vpk")).then_some((version, path))
    })
    .collect::<Vec<_>>();
  history_paths.sort_by_key(|(version, _)| *version);

  let mut tables = TABLE_PATHS
    .iter()
    .map(|path| ((*path).to_string(), Vec::new()))
    .collect::<Vec<_>>();
  for (version, path) in history_paths {
    let archive = VpkArchive::open(&path)?;
    for (table_path, snapshots) in &mut tables {
      let Ok(bytes) = archive.extract_entry(table_path) else {
        continue;
      };
      let root = decode_vdata(&bytes)?;
      snapshots.push((version, root));
    }
  }
  for (path, snapshots) in &tables {
    println!("{path}: {} historical builds", snapshots.len());
  }
  let bytes = encode_history_index(&tables)?;
  if let Some(parent) = output.parent() {
    fs::create_dir_all(parent)?;
  }
  fs::write(output, &bytes)?;
  println!("wrote {} bytes to {}", bytes.len(), output.display());
  Ok(())
}

fn decode_vdata(bytes: &[u8]) -> PocResult<Kv3Value> {
  let resource = Resource::parse(bytes)?;
  let data = resource.data_block()?;
  Ok(kv3::decode(data)?)
}

fn localization_fingerprint(file_path: &str, token: &str, value: &str) -> [u8; 32] {
  let mut hasher = Sha256::new();
  for part in [
    normalized_path(file_path),
    token.to_ascii_lowercase(),
    value.to_string(),
  ] {
    hasher.update(part.len().to_le_bytes());
    hasher.update(part.as_bytes());
  }
  hasher.finalize().into()
}

fn normalized_path(path: &str) -> String {
  path.replace('\\', "/").to_ascii_lowercase()
}

fn parse_localization_tokens(bytes: &[u8], source: &str) -> PocResult<BTreeMap<String, String>> {
  let text = std::str::from_utf8(bytes)
    .map_err(|error| format!("{source} is not UTF-8 localization text: {error}"))?;
  let text = text.strip_prefix('\u{feff}').unwrap_or(text);
  let Ok(parsed) = keyvalues_parser::parse(text) else {
    return parse_localization_lines(text, source);
  };
  if !parsed.key.eq_ignore_ascii_case("lang") {
    return Err(format!("{source} has {:?} as its root instead of lang", parsed.key).into());
  }
  let root = parsed
    .value
    .get_obj()
    .ok_or_else(|| format!("{source} has a non-object lang root"))?;
  let token_object = root
    .iter()
    .find(|(candidate, _)| candidate.eq_ignore_ascii_case("Tokens"))
    .and_then(|(_, values)| values.last())
    .and_then(Value::get_obj)
    .ok_or_else(|| format!("{source} has no Tokens object"))?;
  let mut tokens = BTreeMap::new();
  for (token, values) in token_object.iter() {
    if let Some(value) = values.last().and_then(Value::get_str) {
      tokens.insert(token.to_string(), value.to_string());
    }
  }
  Ok(tokens)
}

fn parse_localization_lines(text: &str, source: &str) -> PocResult<BTreeMap<String, String>> {
  let mut tokens = BTreeMap::new();
  let mut found_tokens = false;
  let mut in_tokens = false;

  for line in text.lines() {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with("//") {
      continue;
    }
    if !in_tokens {
      if let Ok(fields) = parse_quoted_fields(trimmed)
        && fields.len() == 1
        && fields[0].eq_ignore_ascii_case("Tokens")
      {
        found_tokens = true;
      }
      if found_tokens && trimmed.contains('{') {
        in_tokens = true;
      }
      continue;
    }
    if trimmed.starts_with('}') {
      break;
    }
    if let Ok(fields) = parse_quoted_fields(trimmed)
      && fields.len() >= 2
    {
      tokens.insert(fields[0].clone(), fields[1].clone());
    }
  }

  if !found_tokens || !in_tokens {
    return Err(format!("{source} has no readable Tokens object").into());
  }
  Ok(tokens)
}

fn parse_quoted_fields(line: &str) -> Result<Vec<String>, ()> {
  let mut fields = Vec::new();
  let mut chars = line.chars().peekable();
  while let Some(character) = chars.next() {
    if character == '/' && chars.peek() == Some(&'/') {
      break;
    }
    if character != '"' {
      continue;
    }
    let mut field = String::new();
    let mut closed = false;
    while let Some(character) = chars.next() {
      match character {
        '"' => {
          closed = true;
          break;
        }
        '\\' => {
          let escaped = chars.next().ok_or(())?;
          field.push(match escaped {
            'n' => '\n',
            'r' => '\r',
            't' => '\t',
            other => other,
          });
        }
        other => field.push(other),
      }
    }
    if !closed {
      return Err(());
    }
    fields.push(field);
  }
  Ok(fields)
}
