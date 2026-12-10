use crate::app_runtime::AppHandle;
use crate::download_manager::{
  DownloadFileDto, DownloadManager, DownloadStatus, DownloadTask, LateSources,
};
use crate::errors::Error;
use crate::mod_manager::{ModFileTree, mods_store};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;
use ts_rs::TS;

use super::mods::InstalledModInfo;
use super::server_profiles::validate_addons_subfolder;
use super::state::{DOWNLOAD_MANAGER, MANAGER, game_path};

pub(crate) async fn get_download_manager(app_handle: AppHandle) -> &'static DownloadManager {
  DOWNLOAD_MANAGER
    .get_or_init(|| async { DownloadManager::new(app_handle) })
    .await
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum FileserverPreference {
  Default,
  Auto,
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn queue_download(
  app_handle: AppHandle,
  catalog_state: State<'_, super::gamebanana_catalog::GameBananaCatalogState>,
  native_sources: State<'_, crate::providers::native_sources::NativeSourceManager>,
  policy: State<'_, super::policy::PolicyState>,
  mod_id: String,
  attempt_id: String,
  files: Vec<DownloadFileDto>,
  profile_folder: Option<String>,
  fileserver_preference: FileserverPreference,
  _is_map: bool,
  source_component_ids: Option<Vec<String>>,
) -> Result<(), Error> {
  log::info!(
    "Received download request for mod: {mod_id} with {} files (profile: {profile_folder:?})",
    files.len()
  );

  let resolved_files = resolve_download_files(
    &native_sources,
    &catalog_state,
    &policy,
    &mod_id,
    &files,
    fileserver_preference,
  )
  .await?;

  let component_plan = native_download_selection(
    &native_sources,
    &mod_id,
    &files,
    source_component_ids.as_deref().unwrap_or_default(),
  )
  .await?;

  let target_dir = crate::mod_manager::mods_store::dir(&app_handle)?.join(&mod_id);

  let task = DownloadTask {
    mod_id,
    files: resolved_files,
    target_dir,
    profile_folder,
    is_profile_import: false,
    native_component_plan: component_plan.is_some(),
    file_tree: component_plan,
    attempt_id: Some(attempt_id),
  };

  let manager = get_download_manager(app_handle).await;
  manager.queue_download(task).await
}

pub(crate) async fn native_download_selection(
  sources: &crate::providers::native_sources::NativeSourceManager,
  mod_id: &str,
  files: &[DownloadFileDto],
  component_ids: &[String],
) -> Result<Option<ModFileTree>, Error> {
  use crate::providers::native_sources::{
    build_component_selection, parse_artifact_reference, validate_source_listing_slug,
  };
  if !validate_source_listing_slug(mod_id) {
    return Ok(None);
  }
  let record = sources.mod_by_remote_id(mod_id).await?;
  let release = record
    .listing
    .release
    .ok_or_else(|| Error::InvalidInput("Source has no installable release".into()))?;
  let mut artifacts = Vec::new();
  for file in files {
    let reference = parse_artifact_reference(&file.url)?;
    if reference.source_key != record.source.key
      || reference.listing_id != record.listing.id
      || reference.release_id != release.id
      || reference.content_revision != release.content_revision
    {
      return Err(Error::InvalidInput(
        "Exact source selection is no longer available".into(),
      ));
    }
    artifacts.push(reference.artifact_id);
  }
  build_component_selection(&release, component_ids, &artifacts)
}

pub(crate) fn ensure_download_allowed(
  policy: &super::policy::PolicyState,
  mod_id: &str,
) -> Result<(), Error> {
  if crate::providers::native_sources::validate_source_listing_slug(mod_id) {
    return Ok(());
  }
  crate::providers::SubmissionRef::parse_slug(mod_id)
    .map_err(|_| Error::InvalidInput("Invalid download identity".to_string()))?;
  policy.ensure_download_allowed(mod_id)
}

pub(crate) async fn resolve_download_files(
  native_sources: &crate::providers::native_sources::NativeSourceManager,
  catalog_state: &super::gamebanana_catalog::GameBananaCatalogState,
  policy: &super::policy::PolicyState,
  mod_id: &str,
  files: &[DownloadFileDto],
  fileserver_preference: FileserverPreference,
) -> Result<Vec<DownloadFileDto>, Error> {
  ensure_download_allowed(policy, mod_id)?;
  if files.is_empty() || files.len() > 100 {
    return Err(Error::InvalidInput(
      "A download must contain between 1 and 100 files".to_string(),
    ));
  }

  // One cache lookup at a time among this mod's files, as when each file
  // looked its caches up while resolving.
  let lookup_turn = Arc::new(tokio::sync::Mutex::new(()));
  let mut resolved_files = Vec::with_capacity(files.len());
  for file in files {
    let resolved = if file.url.starts_with("dmm-source-file://") {
      let reference = crate::providers::native_sources::parse_artifact_reference(&file.url)?;
      if crate::providers::native_sources::listing_slug(
        &reference.source_key,
        &reference.listing_id,
      ) != mod_id
      {
        return Err(Error::InvalidInput(
          "Source artifact belongs to another listing".into(),
        ));
      }
      let artifact = native_sources
        .resolve_artifact(
          &reference.source_key,
          &reference.listing_id,
          &reference.release_id,
          &reference.content_revision,
          &reference.artifact_id,
        )
        .await?;
      validate_download_file_name(&artifact.filename)?;
      DownloadFileDto {
        url: artifact.url.clone(),
        fallback_urls: Vec::new(),
        name: artifact.filename.clone(),
        size: artifact.size.unwrap_or(0),
        md5_checksum: artifact
          .hashes
          .as_ref()
          .and_then(|hashes| hashes.md5.clone()),
        native_artifact: Some(artifact),
        late_sources: None,
      }
    } else if crate::providers::native_sources::validate_source_listing_slug(mod_id) {
      return Err(Error::InvalidInput(
        "Native downloads require a stable source artifact reference".into(),
      ));
    } else if file.url.starts_with("gamebanana-file://") {
      resolve_gamebanana_file(
        catalog_state,
        mod_id,
        &file.url,
        fileserver_preference,
        &lookup_turn,
      )
      .await?
    } else {
      validate_download_file_name(&file.name)?;
      crate::download_manager::downloader::validate_download_url(&file.url)?;
      file.clone()
    };
    resolved_files.push(resolved);
  }

  Ok(resolved_files)
}

async fn resolve_gamebanana_file(
  state: &super::gamebanana_catalog::GameBananaCatalogState,
  mod_id: &str,
  token: &str,
  fileserver_preference: FileserverPreference,
  lookup_turn: &Arc<tokio::sync::Mutex<()>>,
) -> Result<DownloadFileDto, Error> {
  let (submission, file_id) = parse_gamebanana_file_token(mod_id, token)?;
  let backend = state.backend()?;
  let page = backend
    .client
    .download_page(&submission, &tokio_util::sync::CancellationToken::new())
    .await?;
  // The cached update snapshot either predates this install or offered a file
  // the author has since deleted; the next check should see live files.
  backend
    .catalog
    .delete_cached_update(submission.clone())
    .await?;
  if page.is_trashed || page.is_withheld {
    super::gamebanana_catalog::drop_hidden_submission(&backend.catalog, submission).await;
    return Err(Error::ProviderSubmissionUnavailable);
  }
  let Some(file) = page
    .files
    .into_iter()
    .chain(page.archived_files)
    .find(|candidate| candidate.id == file_id)
  else {
    return Err(Error::ProviderInvalidResponse(
      "GameBanana file was not found".to_string(),
    ));
  };
  validate_download_file_name(&file.name)?;
  let canonical_origin = crate::runtime_environment::current()
    .e2e()
    .map(|configuration| configuration.endpoint(crate::runtime_environment::ServiceName::Downloads))
    .unwrap_or("https://gamebanana.com");
  let category = submission.submission_type.gamebanana_path();
  // Default uses the caches only once its standard links have failed, so it
  // looks them up then instead of delaying every download.
  let (caches, late_sources) = match fileserver_preference {
    FileserverPreference::Auto => {
      let servers = backend.fileservers(false).await;
      (online_caches(servers, category, &file.name).await, None)
    }
    FileserverPreference::Default => {
      let (file_name, lookup_turn) = (file.name.clone(), Arc::clone(lookup_turn));
      let lookup = LateSources::new(move || {
        let (backend, file_name) = (Arc::clone(&backend), file_name.clone());
        let lookup_turn = Arc::clone(&lookup_turn);
        async move {
          let _turn = lookup_turn.lock().await;
          online_caches(backend.fileservers(false).await, category, &file_name).await
        }
      });
      (Vec::new(), Some(lookup))
    }
  };
  let mut urls = download_sources(
    fileserver_preference,
    [
      file.download_url,
      format!("{canonical_origin}/dl/{file_id}"),
    ],
    caches,
  );
  for url in &urls {
    crate::download_manager::downloader::validate_download_url(url)?;
  }
  let download_url = urls.remove(0);
  Ok(DownloadFileDto {
    url: download_url,
    fallback_urls: urls,
    name: file.name,
    size: file.size,
    md5_checksum: file.md5,
    native_artifact: None,
    late_sources,
  })
}

async fn online_caches(
  servers: Result<Vec<super::gamebanana_catalog::GameBananaFileserverDto>, Error>,
  category: &str,
  file_name: &str,
) -> Vec<String> {
  match servers {
    Ok(servers) => find_fileservers_with_file(&servers, category, file_name).await,
    Err(error) => {
      log::warn!("GameBanana fileserver directory unavailable; using canonical URL: {error}");
      Vec::new()
    }
  }
}

/// The URLs a GameBanana file can be downloaded from, deduplicated, in the
/// order the download manager tries them. `standard` is the file's own link
/// and its `/dl/<id>` link. Auto tries the caches first. Default tries only
/// the standard links here; its caches are `LateSources`, tried after them
/// because `/dl/` can keep redirecting to the same dead cache.
fn download_sources(
  preference: FileserverPreference,
  standard: [String; 2],
  caches: Vec<String>,
) -> Vec<String> {
  let ordered: Vec<String> = match preference {
    FileserverPreference::Auto => caches.into_iter().chain(standard).collect(),
    FileserverPreference::Default => standard.into(),
  };
  let mut urls = Vec::new();
  for url in ordered {
    if !url.is_empty() && !urls.contains(&url) {
      urls.push(url);
    }
  }
  urls
}

const MAX_FILESERVER_PROBES: usize = 3;

/// Orders online caches by activity and keeps those serving this file.
async fn find_fileservers_with_file(
  servers: &[super::gamebanana_catalog::GameBananaFileserverDto],
  category: &str,
  file_name: &str,
) -> Vec<String> {
  let mut candidates: Vec<_> = servers
    .iter()
    .filter(|server| server.state == "up")
    .collect();
  candidates.sort_by_key(|server| {
    std::cmp::Reverse(
      server
        .stats
        .as_ref()
        .map(|stats| stats.rate_bytes)
        .unwrap_or_default(),
    )
  });

  let client = match crate::proxy::build_http_client(|builder| {
    builder
      .timeout(std::time::Duration::from_secs(5))
      .redirect(reqwest::redirect::Policy::none())
  }) {
    Ok(client) => client,
    Err(error) => {
      log::warn!("Could not build fileserver probe client; using canonical URL: {error}");
      return Vec::new();
    }
  };

  let probes = candidates
    .into_iter()
    .take(MAX_FILESERVER_PROBES)
    .map(|server| {
      let client = &client;
      async move {
        let url = fileserver_url(&server.domain, category, file_name);
        if crate::download_manager::downloader::validate_download_url(&url).is_err() {
          return None;
        }
        match client.head(&url).send().await {
          Ok(response) if response.status().is_success() => Some(url),
          Ok(response) => {
            log::info!(
              "{} cannot serve {file_name} ({})",
              server.name,
              response.status()
            );
            None
          }
          Err(error) => {
            log::info!("{} is unreachable ({error})", server.name);
            None
          }
        }
      }
    });
  // Probes run together, but the busiest server that serves the file still wins.
  let found = futures::future::join_all(probes)
    .await
    .into_iter()
    .flatten()
    .collect::<Vec<_>>();
  if found.is_empty() {
    log::info!("No fileserver serves {file_name}; using canonical URL");
  }
  found
}

/// E2E worlds serve every cache from the fixture origin, under
/// `/fileservers/<domain>/`.
fn fileserver_url(domain: &str, category: &str, file_name: &str) -> String {
  let origin = crate::runtime_environment::current()
    .e2e()
    .map(|configuration| {
      let downloads = configuration.endpoint(crate::runtime_environment::ServiceName::Downloads);
      format!("{downloads}/fileservers/{domain}")
    })
    .unwrap_or_else(|| format!("https://{domain}"));
  format!("{origin}/{category}/{}", urlencoding::encode(file_name))
}

fn parse_gamebanana_file_token(
  mod_id: &str,
  token: &str,
) -> Result<(crate::providers::SubmissionRef, u64), Error> {
  let parsed = reqwest::Url::parse(token)
    .map_err(|_| Error::InvalidInput("Invalid GameBanana file token".to_string()))?;
  if parsed.scheme() != "gamebanana-file"
    || parsed.query().is_some()
    || parsed.fragment().is_some()
    || !parsed.username().is_empty()
    || parsed.password().is_some()
    || parsed.port().is_some()
  {
    return Err(Error::InvalidInput(
      "Invalid GameBanana file token".to_string(),
    ));
  }
  let slug = parsed
    .host_str()
    .ok_or_else(|| Error::InvalidInput("GameBanana file token has no submission".to_string()))?;
  let segments = parsed
    .path_segments()
    .map(Iterator::collect::<Vec<_>>)
    .ok_or_else(|| Error::InvalidInput("GameBanana file token has no file".to_string()))?;
  let [file_id] = segments.as_slice() else {
    return Err(Error::InvalidInput(
      "Invalid GameBanana file token".to_string(),
    ));
  };
  if file_id.is_empty() {
    return Err(Error::InvalidInput(
      "GameBanana file token has no file".to_string(),
    ));
  }
  let submission = crate::providers::SubmissionRef::parse_slug(slug)
    .map_err(|_| Error::InvalidInput("Invalid GameBanana submission".to_string()))?;
  if slug != mod_id || submission.provider != crate::providers::SubmissionProvider::Gamebanana {
    return Err(Error::InvalidInput(
      "GameBanana file token does not match the requested submission".to_string(),
    ));
  }
  let file_id = file_id
    .parse::<u64>()
    .map_err(|_| Error::InvalidInput("Invalid GameBanana file identity".to_string()))?;
  Ok((submission, file_id))
}

pub(crate) fn validate_download_file_name(file_name: &str) -> Result<(), Error> {
  if file_name.is_empty()
    || file_name.len() > 255
    || file_name.contains('/')
    || file_name.contains('\\')
    || file_name.contains("..")
    || file_name.chars().any(|character| {
      character.is_control() || matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*')
    })
    || file_name.ends_with(['.', ' '])
  {
    return Err(Error::InvalidInput(
      "Invalid download file name".to_string(),
    ));
  }
  Ok(())
}

#[tauri::command]
pub async fn cancel_download(app_handle: AppHandle, mod_id: String) -> Result<(), Error> {
  let manager = get_download_manager(app_handle).await;
  manager.cancel_download(&mod_id).await
}

#[tauri::command]
pub async fn pause_download(app_handle: AppHandle, mod_id: String) -> Result<(), Error> {
  let manager = get_download_manager(app_handle).await;
  manager.pause_download(&mod_id).await
}

#[tauri::command]
pub async fn resume_download(app_handle: AppHandle, mod_id: String) -> Result<(), Error> {
  let manager = get_download_manager(app_handle).await;
  manager.resume_download(&mod_id).await
}

/// Mirrors the "Faster downloads" setting into the downloader. A file that
/// already started keeps the mode it started with.
#[tauri::command]
pub async fn set_segmented_downloads(enabled: bool) -> Result<(), Error> {
  log::info!("Segmented downloads {}", if enabled { "on" } else { "off" });
  crate::download_manager::budget::app_budget().set_segmented_enabled(enabled);
  Ok(())
}

#[tauri::command]
pub async fn get_download_status(
  app_handle: AppHandle,
  mod_id: String,
) -> Result<Option<DownloadStatus>, Error> {
  let manager = get_download_manager(app_handle).await;
  manager.get_download_status(&mod_id).await
}

#[tauri::command]
pub async fn get_all_downloads(app_handle: AppHandle) -> Result<Vec<DownloadStatus>, Error> {
  let manager = get_download_manager(app_handle).await;
  manager.get_all_downloads().await
}

#[tauri::command]
pub async fn clear_download_cache() -> Result<u64, Error> {
  let mod_manager = MANAGER.lock().unwrap();
  mod_manager.clear_download_cache()
}

#[derive(Debug, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct DownloadCacheLocation {
  pub path: String,
  pub is_custom: bool,
}

fn download_cache_location(app_handle: &AppHandle) -> Result<DownloadCacheLocation, Error> {
  Ok(DownloadCacheLocation {
    path: mods_store::dir(app_handle)?.to_string_lossy().into_owned(),
    is_custom: mods_store::custom_dir(app_handle).is_some(),
  })
}

#[tauri::command]
pub async fn get_download_cache_location(
  app_handle: AppHandle,
) -> Result<DownloadCacheLocation, Error> {
  download_cache_location(&app_handle)
}

/// Moves the mod store into `path`, or back to app data when `path` is None.
#[tauri::command]
pub async fn set_download_cache_location(
  app_handle: AppHandle,
  path: Option<String>,
) -> Result<DownloadCacheLocation, Error> {
  if let Some(downloads) = DOWNLOAD_MANAGER.get()
    && downloads.is_busy().await
  {
    return Err(Error::InvalidInput(
      "Wait for downloads to finish before moving the download cache".to_string(),
    ));
  }

  tokio::task::spawn_blocking(move || {
    // Held for the whole move so installs never read a half-moved store.
    // Its rebuilds would go on landing in the old store. Asked before taking
    // the manager, which a bench copy under way would hold up.
    if crate::squads::bench::current().is_some() {
      return Err(Error::InvalidInput(
        "Stop the skin test bench before moving the download cache".to_string(),
      ));
    }
    let manager = MANAGER
      .lock()
      .map_err(|_| Error::BackgroundTaskFailed("Mod manager lock poisoned".to_string()))?;
    let current = mods_store::dir(&app_handle)?;
    let default = mods_store::default_dir(&app_handle)?;
    let target = match path {
      Some(path) => mods_store::target_for(std::path::Path::new(&path))?,
      None => default.clone(),
    };
    let forbidden: Vec<_> = manager
      .get_steam_manager()
      .get_game_path()
      .map(|game| game.join("game").join("citadel").join("addons"))
      .into_iter()
      .collect();

    mods_store::relocate(&current, &target, &forbidden)?;
    if let Err(error) =
      mods_store::save_custom_dir(&app_handle, (target != default).then_some(target.as_path()))
    {
      if let Err(undo_error) = mods_store::relocate(&target, &current, &[]) {
        log::error!("Could not move the download cache back to {current:?}: {undo_error}");
      }
      return Err(error);
    }
    mods_store::allow_frontend_access(&app_handle, &target);
    log::info!("Download cache moved from {current:?} to {target:?}");
    download_cache_location(&app_handle)
  })
  .await
  .map_err(|error| Error::BackgroundTaskFailed(error.to_string()))?
}

const SERVER_FOLDER_PREFIX: &str = "server_";
const CUSTOM_PROVIDER_MAX_BYTES: u64 = 512 * 1024 * 1024;
const CUSTOM_PROVIDER_ALLOWED_EXTS: &[&str] = &["vpk", "zip", "7z", "rar"];

fn validate_custom_file_name(file_name: &str) -> Result<(), Error> {
  if file_name.is_empty()
    || file_name.contains('/')
    || file_name.contains('\\')
    || file_name.contains("..")
  {
    return Err(Error::InvalidInput(
      "Invalid custom mod file name".to_string(),
    ));
  }

  let ext_ok = std::path::Path::new(file_name)
    .extension()
    .and_then(|e| e.to_str())
    .map(|e| {
      let lower = e.to_ascii_lowercase();
      CUSTOM_PROVIDER_ALLOWED_EXTS.contains(&lower.as_str())
    })
    .unwrap_or(false);

  if !ext_ok {
    return Err(Error::InvalidInput(format!(
      "Custom mod file must have one of these extensions: {}",
      CUSTOM_PROVIDER_ALLOWED_EXTS.join(", ")
    )));
  }

  Ok(())
}

/// Rejects anything that is not a public https endpoint, including hosts that
/// resolve to loopback/private/link-local addresses. Every command that
/// downloads from a caller- or manifest-supplied URL must go through this.
pub(crate) async fn validate_custom_provider_url(url_str: &str) -> Result<(), Error> {
  let parsed = reqwest::Url::parse(url_str)
    .map_err(|e| Error::InvalidInput(format!("Invalid custom provider URL: {e}")))?;

  if parsed.scheme() != "https" {
    return Err(Error::InvalidInput(
      "Custom provider URL must use https://".to_string(),
    ));
  }

  let host = parsed
    .host_str()
    .ok_or_else(|| Error::InvalidInput("Custom provider URL has no host".to_string()))?
    .to_string();
  let port = parsed.port_or_known_default().unwrap_or(443);

  let addrs: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
    .await
    .map_err(|e| Error::Network(format!("Failed to resolve {host}: {e}")))?
    .collect();

  if addrs.is_empty() {
    return Err(Error::Network(format!(
      "Custom provider host {host} did not resolve"
    )));
  }

  for addr in &addrs {
    let ip = addr.ip();
    let is_blocked = match ip {
      std::net::IpAddr::V4(v4) => {
        v4.is_loopback()
          || v4.is_private()
          || v4.is_link_local()
          || v4.is_broadcast()
          || v4.is_multicast()
          || v4.is_unspecified()
          || v4.is_documentation()
      }
      std::net::IpAddr::V6(v6) => {
        v6.is_loopback() || v6.is_multicast() || v6.is_unspecified() || v6.is_unique_local()
      }
    };
    if is_blocked {
      return Err(Error::UnauthorizedPath(format!(
        "Refusing to download from non-public address {ip}"
      )));
    }
  }

  Ok(())
}

#[tauri::command]
pub async fn download_custom_provider_mod(
  server_folder: String,
  url: String,
  file_name: String,
) -> Result<(), Error> {
  log::info!("Downloading custom provider mod into {server_folder}: {file_name} from {url}");

  if !server_folder.starts_with(SERVER_FOLDER_PREFIX) {
    return Err(Error::InvalidInput(format!(
      "Expected server folder name with '{SERVER_FOLDER_PREFIX}' prefix, got: {server_folder}"
    )));
  }
  validate_addons_subfolder(&server_folder)?;
  validate_custom_file_name(&file_name)?;
  validate_custom_provider_url(&url).await?;

  let addons_path = game_path()?.join("game").join("citadel").join("addons");
  let folder_path = addons_path.join(&server_folder);
  std::fs::create_dir_all(&folder_path)?;

  let target_path = folder_path.join(&file_name);

  let addons_canonical = addons_path
    .canonicalize()
    .map_err(|_| Error::UnauthorizedPath("Unable to resolve addons directory".to_string()))?;
  let folder_canonical = folder_path
    .canonicalize()
    .map_err(|_| Error::UnauthorizedPath("Unable to resolve server folder".to_string()))?;

  if !folder_canonical.starts_with(&addons_canonical) {
    return Err(Error::UnauthorizedPath(
      "Server folder must be within addons directory".to_string(),
    ));
  }

  let cancel_token = tokio_util::sync::CancellationToken::new();
  crate::download_manager::downloader::download_file_with_limit(
    &url,
    &target_path,
    |_progress| {},
    cancel_token,
    Some(CUSTOM_PROVIDER_MAX_BYTES),
  )
  .await?;

  log::info!("Custom provider mod downloaded to: {target_path:?}");
  Ok(())
}

#[cfg(debug_assertions)]
#[tauri::command]
pub async fn debug_queue_local_zip(
  app_handle: AppHandle,
  mod_id: String,
  zip_path: String,
) -> Result<(), Error> {
  use super::fonts::get_validated_mod_folder_path;

  let path = std::path::Path::new(&zip_path);
  if !path.exists() {
    return Err(Error::Io(std::io::Error::new(
      std::io::ErrorKind::NotFound,
      format!("zip not found: {zip_path}"),
    )));
  }

  let size = std::fs::metadata(path)?.len();
  let file_name = path
    .file_name()
    .and_then(|n| n.to_str())
    .unwrap_or("mod.zip")
    .to_string();

  let target_dir = get_validated_mod_folder_path(&mod_id)?;
  std::fs::create_dir_all(&target_dir)?;

  let dest = target_dir.join(&file_name);
  std::fs::copy(path, &dest)?;

  let task = DownloadTask {
    mod_id,
    files: vec![DownloadFileDto {
      url: String::new(),
      fallback_urls: Vec::new(),
      name: file_name,
      size,
      md5_checksum: None,
      native_artifact: None,
      late_sources: None,
    }],
    target_dir,
    profile_folder: None,
    is_profile_import: false,
    file_tree: None,
    native_component_plan: false,
    attempt_id: None,
  };

  DownloadManager::process_local_file(task, dest, app_handle).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportMod {
  pub mod_id: String,
  pub mod_name: String,
  pub download_files: Vec<DownloadFileDto>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub file_tree: Option<ModFileTree>,
  #[serde(default)]
  pub is_map: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportProgressEvent {
  pub current_step: String,
  pub current_mod_index: usize,
  pub total_mods: usize,
  pub current_mod_name: String,
  pub overall_progress: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportResult {
  pub profile_folder: String,
  pub succeeded: Vec<String>,
  pub failed: Vec<(String, String)>,
  pub installed_mods: Vec<InstalledModInfo>,
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn validate_custom_file_name_accepts_known_extensions() {
    for ext in &["vpk", "zip", "7z", "rar", "VPK", "Zip"] {
      let name = format!("modfile.{ext}");
      assert!(
        validate_custom_file_name(&name).is_ok(),
        "should accept {name}"
      );
    }
  }

  #[test]
  fn validate_custom_file_name_rejects_unknown_extension() {
    assert!(validate_custom_file_name("modfile.exe").is_err());
    assert!(validate_custom_file_name("modfile.html").is_err());
    assert!(validate_custom_file_name("modfile").is_err());
  }

  #[test]
  fn validate_custom_file_name_rejects_traversal_or_separators() {
    assert!(validate_custom_file_name("../foo.vpk").is_err());
    assert!(validate_custom_file_name("foo/bar.vpk").is_err());
    assert!(validate_custom_file_name("foo\\bar.vpk").is_err());
    assert!(validate_custom_file_name("").is_err());
  }

  #[test]
  fn validate_download_file_name_rejects_cross_platform_unsafe_names() {
    assert!(validate_download_file_name("archive.zip").is_ok());
    for name in [
      "../archive.zip",
      "folder/archive.zip",
      "folder\\archive.zip",
      "drive:archive.zip",
      "archive?.zip",
      "archive.zip ",
      "",
    ] {
      assert!(
        validate_download_file_name(name).is_err(),
        "accepted {name:?}"
      );
    }
  }

  #[test]
  fn gamebanana_file_tokens_must_match_the_requested_submission() {
    let (submission, file_id) =
      parse_gamebanana_file_token("snd-42", "gamebanana-file://snd-42/7").unwrap();
    assert_eq!(submission.to_slug().unwrap(), "snd-42");
    assert_eq!(file_id, 7);

    assert!(parse_gamebanana_file_token("42", "gamebanana-file://snd-42/7").is_err());
    assert!(parse_gamebanana_file_token("42", "gamebanana-file://43/7").is_err());
    assert!(parse_gamebanana_file_token("42", "gamebanana-file://42/7?mirror=evil").is_err());
  }

  const STANDARD: &str = "https://gamebanana.com/dl/7";
  const CACHE: &str = "https://filecache45.gamebanana.com/mods/mod.zip";

  fn sources(
    preference: FileserverPreference,
    standard: [&str; 2],
    caches: &[&str],
  ) -> Vec<String> {
    download_sources(
      preference,
      standard.map(str::to_string),
      caches.iter().map(|url| url.to_string()).collect(),
    )
  }

  #[test]
  fn auto_routing_tries_caches_before_the_standard_link() {
    assert_eq!(
      sources(FileserverPreference::Auto, [STANDARD, STANDARD], &[CACHE]),
      [CACHE, STANDARD]
    );
  }

  #[test]
  fn no_cache_found_leaves_only_the_standard_link() {
    for preference in [FileserverPreference::Default, FileserverPreference::Auto] {
      assert_eq!(
        sources(preference, [STANDARD, ""], &[]),
        [STANDARD],
        "{preference:?}"
      );
    }
  }
}
