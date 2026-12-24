//! Keeps an uploaded background image in a file of its own. Inside the saved
//! settings it would be written again with every change to them.

use std::io::Write;
use std::path::{Path, PathBuf};

use base64::Engine;
use sha2::{Digest, Sha256};
use tauri::Manager;

use crate::app_runtime::AppHandle;
use crate::errors::Error;

fn directory(app: &AppHandle) -> Result<PathBuf, Error> {
  Ok(crate::runtime_environment::app_local_data_dir(app)?.join("app-background"))
}

/// Lets the page load the images.
pub fn allow_access(app: &AppHandle) -> Result<(), Error> {
  app
    .asset_protocol_scope()
    .allow_directory(directory(app)?, false)?;
  Ok(())
}

/// Stores the image of a data URL and returns its path. Earlier images stay,
/// since the settings on disk may still name one of them.
#[tauri::command]
pub async fn store_app_background(app: AppHandle, data_url: String) -> Result<PathBuf, Error> {
  let directory = directory(&app)?;
  tauri::async_runtime::spawn_blocking(move || store(&directory, &data_url))
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

/// Removes every stored image but `keep`, the one the settings on disk name.
#[tauri::command]
pub async fn remove_unused_app_backgrounds(
  app: AppHandle,
  keep: Option<PathBuf>,
) -> Result<(), Error> {
  let directory = directory(&app)?;
  tauri::async_runtime::spawn_blocking(move || remove_others(&directory, keep.as_deref()))
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))
}

fn store(directory: &Path, data_url: &str) -> Result<PathBuf, Error> {
  let (extension, encoded) = data_url
    .strip_prefix("data:image/")
    .and_then(|rest| rest.split_once(";base64,"))
    .ok_or_else(|| Error::InvalidInput("The background is not an image".into()))?;
  let extension: String = extension
    .chars()
    .take_while(char::is_ascii_alphanumeric)
    .collect();
  let bytes = base64::engine::general_purpose::STANDARD
    .decode(encoded)
    .map_err(|error| Error::InvalidInput(format!("The background could not be read: {error}")))?;
  std::fs::create_dir_all(directory)?;
  // Named by content, so the page never shows a cached earlier image.
  let name = hex::encode(&Sha256::digest(&bytes)[..16]);
  let path = directory.join(format!("{name}.{extension}"));
  // The settings may already name this file, so a failed write must not damage it.
  let mut staged = tempfile::NamedTempFile::new_in(directory)?;
  staged.write_all(&bytes)?;
  staged.persist(&path).map_err(|error| error.error)?;
  Ok(path)
}

fn remove_others(directory: &Path, keep: Option<&Path>) {
  let keep = keep.and_then(Path::file_name);
  let Ok(entries) = std::fs::read_dir(directory) else {
    return;
  };
  for path in entries.filter_map(|entry| Some(entry.ok()?.path())) {
    if path.file_name() != keep
      && let Err(error) = std::fs::remove_file(&path)
    {
      log::warn!("Could not remove an old background image: {error}");
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keeps_the_image_in_use_and_rejects_anything_else() {
    let root = tempfile::tempdir().unwrap();
    let directory = root.path().join("app-background");
    let first = store(&directory, "data:image/png;base64,Zmlyc3Q=").unwrap();
    let second = store(&directory, "data:image/svg+xml;base64,c2Vjb25k").unwrap();
    assert!(first.exists());

    remove_others(&directory, Some(&second));
    assert!(!first.exists());
    assert_eq!(std::fs::read(&second).unwrap(), b"second");
    assert_eq!(second.extension().unwrap(), "svg");
    assert!(store(&directory, "data:text/html;base64,Zmlyc3Q=").is_err());
    assert!(store(&directory, "data:image/png;base64,***").is_err());

    remove_others(&directory, None);
    assert!(!second.exists());
  }
}
