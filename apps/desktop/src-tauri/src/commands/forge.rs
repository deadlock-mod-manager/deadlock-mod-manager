use crate::app_runtime::AppHandle;
use crate::errors::Error;
use crate::forge_bridge;
use crate::staged_files::{self, Stager};

#[tauri::command]
pub async fn configure_forge_bridge(
  app_handle: AppHandle,
  grants: Vec<crate::builder_sites::BuilderGrant>,
) -> Result<(), Error> {
  forge_bridge::configure(app_handle, &grants).await
}

/// Cleanup only, and deliberately unguarded: it touches the staged payload in
/// app data, never the game install. Blocking it while Deadlock runs would
/// leave the in-flight slot held and the bridge refusing every later install.
#[tauri::command]
pub async fn finish_forge_install(path: String) -> Result<(), Error> {
  let staged = staged_files::take(Stager::Forge, &path)?;

  // Freed before the delete: a file still held open would otherwise leave the
  // bridge refusing every later install, with nothing left to retry.
  forge_bridge::finish(&staged);

  if let Err(error) = tokio::fs::remove_file(&staged).await
    && error.kind() != std::io::ErrorKind::NotFound
  {
    log::warn!(
      "[ForgeBridge] Could not remove staged payload {}: {error}",
      staged.display()
    );
  }

  Ok(())
}
