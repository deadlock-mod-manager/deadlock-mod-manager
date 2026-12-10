use crate::app_runtime::AppHandle;
use crate::commands::state::mods_store_path;
use crate::errors::Error;
use crate::squads::bench::{self, SkinBench};

async fn blocking<T: Send + 'static>(
  task: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
  tauri::async_runtime::spawn_blocking(task)
    .await
    .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

/// Copies the VPK at `path` for the next-match skins and copies it again each
/// time it is rebuilt, until `stop_skin_bench`.
#[tauri::command]
pub async fn start_skin_bench(app_handle: AppHandle, path: String) -> Result<SkinBench, Error> {
  let store = mods_store_path()?;
  blocking(move || bench::start(app_handle, &path, store)).await
}

#[tauri::command]
pub async fn stop_skin_bench() -> Result<(), Error> {
  blocking(|| {
    bench::stop();
    Ok(())
  })
  .await
}

/// Waits out a copy under way, off the main thread.
#[tauri::command]
pub async fn get_skin_bench() -> Result<Option<SkinBench>, Error> {
  blocking(|| Ok(bench::current())).await
}
