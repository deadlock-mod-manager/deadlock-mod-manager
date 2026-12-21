//! Build a live-swappable skin set from the game archive and skin mod VPKs.
use std::{
  collections::BTreeMap,
  error::Error,
  path::{Component, Path, PathBuf},
};

use clap::Parser;
use source2_model::vpk_extract::VpkArchive;
use vpkmanager::skin_set::{self, GameFiles, SkinEntry, SkinSetRequest, Trigger};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Parser)]
#[command(about = "Build a skin set addon without touching game or addon files")]
struct Args {
  /// The game's citadel/pak01_dir.vpk.
  #[arg(long)]
  archive: PathBuf,
  /// Hero model path, e.g. models/heroes_wip/drifter/drifter.vmdl_c.
  #[arg(long)]
  model: String,
  /// Skin mod VPKs in cycle order; use `stock` for the hero's own model.
  #[arg(long, num_args = 1..)]
  skins: Vec<String>,
  /// Look-up pitch for the trigger; omit for plain crouch.
  #[arg(long)]
  pitch: Option<f64>,
  /// Optional max texture width/height (e.g. 1024 or 512) to strip top mips.
  #[arg(long)]
  max_tex_dim: Option<u16>,
  /// Optional directory to write loose content-addressed textures into (e.g. citadel/addons).
  /// When omitted, textures are bundled inside the output VPK.
  #[arg(long)]
  loose_dir: Option<PathBuf>,
  #[arg(long)]
  out: PathBuf,
}

struct Game(VpkArchive);

impl GameFiles for Game {
  fn read(&self, path: &str) -> Option<Vec<u8>> {
    self.0.extract_entry(path).ok()
  }

  fn clips(&self) -> Vec<String> {
    self
      .0
      .list_entries()
      .into_iter()
      .filter(|p| p.ends_with(".vnmclip_c"))
      .collect()
  }
}

fn safe_join(root: &Path, entry_path: &str) -> Result<PathBuf> {
  let normalized = entry_path.replace('\\', "/");
  let mut rel = PathBuf::new();
  for component in Path::new(&normalized).components() {
    match component {
      Component::Normal(part) => {
        let text = part.to_string_lossy();
        let bytes = text.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
          return Err(format!("invalid output path: {entry_path}").into());
        }
        rel.push(part);
      }
      Component::CurDir => {}
      Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
        return Err(format!("invalid output path: {entry_path}").into());
      }
    }
  }
  if rel.as_os_str().is_empty() {
    return Err("output path cannot be empty".into());
  }
  Ok(root.join(rel))
}

fn write_checked(root: &Path, entry_path: &str, bytes: &[u8], skip_existing: bool) -> Result<()> {
  let target = safe_join(root, entry_path)?;
  if skip_existing && target.is_file() {
    return Ok(());
  }
  std::fs::create_dir_all(target.parent().ok_or("bad path")?)?;
  std::fs::write(target, bytes)?;
  Ok(())
}

fn main() -> Result<()> {
  let args = Args::parse();
  let started = std::time::Instant::now();
  let game = Game(VpkArchive::open(&args.archive)?);
  let mut skins = Vec::new();
  for skin in &args.skins {
    if skin == "stock" {
      skins.push(SkinEntry::Stock);
      continue;
    }
    let archive = VpkArchive::open(std::path::Path::new(skin))?;
    let mut files = BTreeMap::new();
    for entry in archive.list_entries() {
      if entry == args.model || entry.ends_with(".vmat_c") || entry.ends_with(".vtex_c") {
        files.insert(entry.clone(), archive.extract_entry(&entry)?);
      }
    }
    skins.push(SkinEntry::Mod {
      label: skin.clone(),
      files,
    });
  }
  let trigger = args
    .pitch
    .map_or(Trigger::Crouch, |pitch_degrees| Trigger::LookUpCrouch {
      pitch_degrees,
    });
  let built = skin_set::build(
    &game,
    &SkinSetRequest {
      model: args.model.clone(),
      skins,
      trigger,
      max_texture_dim: args.max_tex_dim,
    },
  )?;
  let staging = tempfile::tempdir()?;
  for (path, bytes) in &built.files {
    write_checked(staging.path(), path, bytes, false)?;
  }
  if let Some(loose_dir) = &args.loose_dir {
    for (path, bytes) in &built.textures {
      write_checked(loose_dir, path, bytes, true)?;
    }
  } else {
    for (path, bytes) in &built.textures {
      write_checked(staging.path(), path, bytes, false)?;
    }
  }
  let count = vpkmanager::pack::pack_directory(staging.path(), &args.out)?;
  println!("{:#?}", built.report);
  println!(
    "wrote {} ({count} VPK files, {} textures) in {:.1}s",
    args.out.display(),
    built.textures.len(),
    started.elapsed().as_secs_f64()
  );
  Ok(())
}
