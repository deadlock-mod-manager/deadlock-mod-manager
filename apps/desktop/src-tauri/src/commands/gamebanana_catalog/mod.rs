mod activity;
mod state;
mod types;

pub use state::GameBananaCatalogState;
pub use types::{
  CatalogCollectionDetailDto, CatalogCollectionDto, CatalogDonationLinkDto, CatalogDownloadDto,
  CatalogDownloadsDto, CatalogModDto, CatalogModMetadataDto, CatalogPageDto, CatalogSyncStatusDto,
  CatalogUpdateDto, CatalogUpdatesDto, GameBananaFileserverDto, InstalledSubmissionDto,
};

use crate::errors::Error;
use crate::providers::SubmissionRef;
use crate::providers::gamebanana::catalog::{
  Catalog, CatalogAuthor, CatalogCollection, CatalogFacet, CatalogQuery, CatalogRecord,
  SyncOutcome, current_week, weekly_featured,
};
use crate::providers::gamebanana::{ApiResponse, UpdateSnapshot, normalize_profile};
use activity::{CatalogChangelogDto, CatalogCommentsDto};
use regex::Regex;
use std::sync::LazyLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;
use tokio_util::sync::CancellationToken;

const LAST_INCREMENTAL_AT: &str = "last_incremental_at";
const LAST_FULL_SYNC_AT: &str = "last_full_sync_at";
const STALE_AFTER: Duration = Duration::from_secs(60 * 60);

#[tauri::command]
pub async fn synchronize_gamebanana_catalog(
  state: State<'_, GameBananaCatalogState>,
  force_refresh: bool,
  force_reconcile: bool,
) -> Result<CatalogSyncStatusDto, Error> {
  let backend = state.backend()?;
  let outcome = backend.synchronize(force_refresh, force_reconcile).await?;
  inspect_ready_state(&backend, Some(sync_outcome_name(outcome).to_string())).await
}

#[tauri::command]
pub async fn query_gamebanana_catalog(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  mut query: CatalogQuery,
) -> Result<CatalogPageDto, Error> {
  let backend = state.backend()?;
  let stale = catalog_is_stale(&backend.catalog).await?;
  policy.scope_query(&mut query)?;
  let mut page = CatalogPageDto::from_page(backend.catalog.query(query).await?, stale)?;
  policy.apply_to_mods(&mut page.items)?;
  Ok(page)
}

#[tauri::command]
pub async fn get_gamebanana_catalog_facets(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  mut query: CatalogQuery,
) -> Result<Vec<CatalogFacet>, Error> {
  let backend = state.backend()?;
  policy.scope_query(&mut query)?;
  backend.catalog.facets(query).await
}

#[tauri::command]
pub async fn search_gamebanana_catalog_authors(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  mut query: CatalogQuery,
) -> Result<Vec<CatalogAuthor>, Error> {
  let backend = state.backend()?;
  policy.scope_query(&mut query)?;
  backend.catalog.authors(query).await
}

#[tauri::command]
pub async fn list_gamebanana_collections(
  state: State<'_, GameBananaCatalogState>,
) -> Result<Vec<CatalogCollectionDto>, Error> {
  let catalog = &state.backend()?.catalog;
  let mut collections = catalog.collections().await?;
  let featured = weekly_featured(&collections, current_week());
  collections.sort_by_key(|collection| !featured.contains(&collection.collection_id));
  let mut previews = catalog
    .collection_previews(uncovered_ids(collections.iter()))
    .await?;
  let mut heroes = catalog
    .collection_heroes(
      collections
        .iter()
        .map(|collection| collection.collection_id.clone())
        .collect(),
    )
    .await?;
  Ok(
    collections
      .iter()
      .map(|collection| {
        let id = &collection.collection_id;
        CatalogCollectionDto::new(
          collection,
          featured.contains(id),
          previews.remove(id).unwrap_or_default(),
          heroes.remove(id).unwrap_or_default(),
        )
      })
      .collect(),
  )
}

#[tauri::command]
pub async fn get_gamebanana_collection(
  state: State<'_, GameBananaCatalogState>,
  collection_id: String,
) -> Result<Option<CatalogCollectionDetailDto>, Error> {
  let catalog = &state.backend()?.catalog;
  let Some((collection, items)) = catalog.collection(collection_id).await? else {
    return Ok(None);
  };
  let preview_images = catalog
    .collection_previews(uncovered_ids(std::iter::once(&collection)))
    .await?
    .remove(&collection.collection_id)
    .unwrap_or_default();
  let heroes = catalog
    .collection_heroes(vec![collection.collection_id.clone()])
    .await?
    .remove(&collection.collection_id)
    .unwrap_or_default();
  Ok(Some(CatalogCollectionDetailDto {
    collection: CatalogCollectionDto::new(
      &collection,
      weekly_featured(&catalog.collections().await?, current_week())
        .contains(&collection.collection_id),
      preview_images,
      heroes,
    ),
    text: collection.text,
    items: items
      .iter()
      .filter_map(|item| item.to_slug().ok())
      .collect(),
  }))
}

/// GameBanana hid the submission, so the catalog stops listing it until a crawl sees it
/// again.
pub(crate) async fn drop_hidden_submission(catalog: &Catalog, submission: SubmissionRef) {
  if let Err(error) = catalog.tombstone(submission.clone()).await {
    log::warn!("Could not drop hidden submission {submission:?} from the catalog: {error}");
  }
}

fn uncovered_ids<'a>(collections: impl Iterator<Item = &'a CatalogCollection>) -> Vec<String> {
  collections
    .filter(|collection| collection.cover_url.is_none())
    .map(|collection| collection.collection_id.clone())
    .collect()
}

#[tauri::command]
pub async fn get_gamebanana_submission_detail(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  remote_id: String,
) -> Result<CatalogModDto, Error> {
  let backend = state.backend()?;
  let submission = parse_submission(&remote_id)?;
  let cancel = CancellationToken::new();
  let mut mod_data = match backend.client.profile(&submission, &cancel).await {
    Ok(profile) => {
      // Withheld submissions still render with their notice; the rest are gone for good.
      if profile.is_private || profile.is_trashed {
        drop_hidden_submission(&backend.catalog, submission).await;
        return Err(Error::ProviderSubmissionUnavailable);
      }
      let mut normalized = normalize_profile(&profile, submission.submission_type)
        .ok_or(Error::ProviderSubmissionUnavailable)?;
      let root_name = profile
        .root_category
        .as_ref()
        .map(|category| category.name.trim())
        .filter(|name| !name.is_empty());
      match backend
        .catalog
        .resolve_category_path(
          submission.submission_type,
          normalized.category_path.clone(),
          root_name,
        )
        .await
      {
        Ok(path) => normalized.category_path = path,
        Err(error) => log::warn!("Could not resolve categories for {remote_id}: {error}"),
      }
      let resolved_root = if root_name.is_none() {
        match backend
          .catalog
          .category_root(submission.submission_type, &normalized.category_path)
          .await
        {
          Ok(root) => root,
          Err(error) => {
            log::warn!("Could not resolve the category root for {remote_id}: {error}");
            None
          }
        }
      } else {
        None
      };
      let has_root = root_name.is_some() || resolved_root.is_some();
      if let Some(root) = resolved_root {
        normalized.category = root;
      }
      match backend.catalog.get(submission.clone()).await {
        Ok(Some(cached)) => retain_cached_category(&mut normalized, &cached, has_root),
        Ok(None) => {}
        Err(error) => log::warn!("Could not read the cached record for {remote_id}: {error}"),
      }
      normalized.is_map = submission.submission_type == crate::providers::SubmissionType::Mod
        && normalized.category == "Maps";
      // Caching the profile is incidental; a busy catalog must not hide a page we already
      // have. A withheld submission stays out of the catalog's listings.
      if profile.is_hidden() {
        drop_hidden_submission(&backend.catalog, submission).await;
      } else if let Err(error) = backend
        .catalog
        .upsert_records(vec![record_from_profile(
          submission,
          &profile,
          normalized.clone(),
        )])
        .await
      {
        log::warn!("Could not cache the GameBanana profile for {remote_id}: {error}");
      }
      CatalogModDto::from_profile(&profile, normalized)
    }
    Err(provider_error) => {
      log::warn!(
        "GameBanana profile fetch failed for {remote_id}, using the cached record: {provider_error}"
      );
      backend
        .catalog
        .get(submission)
        .await?
        .map(CatalogModDto::from_record)
        .transpose()?
        .ok_or(provider_error)?
    }
  };
  if !policy.apply_to_mod(&mut mod_data)? {
    return Err(Error::InvalidInput(
      "This submission is unavailable by policy".to_string(),
    ));
  }
  Ok(mod_data)
}

#[tauri::command]
pub async fn get_gamebanana_submission_comments(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  remote_id: String,
  page: u32,
) -> Result<CatalogCommentsDto, Error> {
  let backend = state.backend()?;
  let submission = allowed_submission(&policy, &remote_id)?;
  let cancel = CancellationToken::new();
  match backend.client.posts(&submission, page, &cancel).await? {
    ApiResponse::Ok(posts) => Ok(CatalogCommentsDto::from_page(&posts, page)),
    ApiResponse::Rejected { code } if code == "COMMENT_MODE_HIDDEN" => {
      Ok(CatalogCommentsDto::hidden(page))
    }
    ApiResponse::Rejected { code } => Err(Error::ProviderInvalidResponse(format!(
      "comments are unavailable: {code}"
    ))),
  }
}

#[tauri::command]
pub async fn get_gamebanana_submission_changelog(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  remote_id: String,
  page: u32,
) -> Result<CatalogChangelogDto, Error> {
  let backend = state.backend()?;
  let submission = allowed_submission(&policy, &remote_id)?;
  let cancel = CancellationToken::new();
  let updates = backend.client.updates(&submission, page, &cancel).await?;
  Ok(CatalogChangelogDto::from_page(&updates, page))
}

#[tauri::command]
pub async fn get_gamebanana_submission_files(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  remote_id: String,
) -> Result<CatalogDownloadsDto, Error> {
  submission_files(&state, &policy, &remote_id).await
}

#[tauri::command]
pub async fn resolve_gamebanana_download_candidates(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  remote_id: String,
) -> Result<CatalogDownloadsDto, Error> {
  submission_files(&state, &policy, &remote_id).await
}

/// Returns the timestamp of the newest change that counts as an update, if any.
/// Installs that recorded their file ids only react to changes in those files,
/// so optional files added to the same submission don't flag an update.
fn detect_update(snapshot: &UpdateSnapshot, installed: &InstalledSubmissionDto) -> Option<i64> {
  let newest_file = snapshot
    .files
    .iter()
    .filter_map(|file| file.date_added)
    .max();
  let selected = installed
    .selected_file_ids
    .iter()
    .filter_map(|id| id.parse::<u64>().ok())
    .collect::<Vec<_>>();
  if selected.is_empty() {
    let latest = newest_file.map_or(snapshot.remote_updated_at, |file| {
      file.max(snapshot.remote_updated_at)
    });
    return (latest > installed.installed_at).then_some(latest);
  }

  // Page edits bump remote_updated_at, so a skipped update keys off file dates.
  let changed_at = snapshot
    .files
    .iter()
    .filter(|file| selected.contains(&file.id))
    .filter_map(|file| file.date_added)
    .filter(|added| *added > installed.installed_at)
    .max();
  let selected_removed = selected
    .iter()
    .any(|id| !snapshot.files.iter().any(|file| file.id == *id));
  if !selected_removed {
    return changed_at;
  }
  changed_at.max(replacement_added_at(snapshot, installed, &selected))
}

/// GameBanana doesn't link a removed file to its replacement. A versioned
/// name can flag an update, but only the player picks among renamed variants.
fn replacement_added_at(
  snapshot: &UpdateSnapshot,
  installed: &InstalledSubmissionDto,
  selected: &[u64],
) -> Option<i64> {
  let newer = snapshot.files.iter().filter(|file| {
    !file.is_archived
      && !selected.contains(&file.id)
      && file
        .date_added
        .is_some_and(|added| added > installed.installed_at)
  });
  if selected.len() == 1 && snapshot.files.len() == 1 {
    return newer.filter_map(|file| file.date_added).max();
  }
  let missing = installed
    .selected_file_names
    .iter()
    .filter(|name| !snapshot.files.iter().any(|file| &file.name == *name))
    .map(|name| upload_base_name(name))
    .collect::<Vec<_>>();
  let versioned = missing
    .iter()
    .filter_map(|name| versioned_archive(name))
    .collect::<Vec<_>>();
  newer
    .filter(|file| {
      let name = upload_base_name(&file.name);
      missing.contains(&name)
        || versioned_archive(&name).is_some_and(|key| versioned.contains(&key))
    })
    .filter_map(|file| file.date_added)
    .max()
}

// Authors append a version and sometimes a date (qollock_405_16october).
// Keep trailing slot numbers with the extension so hud_v1_1 and hud_v2_2 stay distinct.
fn versioned_archive(name: &str) -> Option<(&str, &str)> {
  static VERSIONED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
      r"^(.+?)[_-](?:v[0-9]+|[0-9]{3,}|[0-9]+\.[0-9]+)(?:\.[0-9]+)*",
      r"(?:[_-][0-9]{1,2}[a-z]+)?((?:[_-][0-9]+)*\.[^.]+)$",
    ))
    .expect("valid versioned archive pattern")
  });
  let (_, [base, suffix]) = VERSIONED.captures(name)?.extract();
  Some((base, suffix))
}

// GameBanana tells uploads that share a file name apart with a random `_xxxxx`
// suffix, so a re-uploaded pack keeps its name up to that suffix. Matches
// `uploadBaseName` in update-download-selection.ts.
fn upload_base_name(name: &str) -> String {
  let name = name.to_lowercase();
  if let Some((stem, extension)) = name.rsplit_once('.')
    && !extension.is_empty()
    && let Some((base, suffix)) = stem.rsplit_once('_')
    && suffix.len() == 5
    && suffix.bytes().all(|byte| byte.is_ascii_hexdigit())
  {
    return format!("{base}.{extension}");
  }
  name
}

const UPDATE_CACHE_TTL_SECS: u64 = 6 * 60 * 60;

#[tauri::command]
pub async fn check_gamebanana_catalog_updates(
  state: State<'_, GameBananaCatalogState>,
  policy: State<'_, super::policy::PolicyState>,
  submissions: Vec<InstalledSubmissionDto>,
) -> Result<CatalogUpdatesDto, Error> {
  let backend = state.backend()?;
  // Observers can overlap while installation changes the query key. Recheck
  // the cache after the preceding caller has finished populating it.
  let _update_check = backend.update_check.lock().await;
  let now = unix_timestamp();
  let mut resolved = Vec::new();
  let mut pending = Vec::new();
  let mut unknown = Vec::new();
  for installed in submissions {
    let submission = parse_submission(&installed.remote_id)?;
    if resolved.iter().any(
      |(existing, _, _): &(
        SubmissionRef,
        InstalledSubmissionDto,
        crate::providers::gamebanana::UpdateSnapshot,
      )| existing == &submission,
    ) || pending
      .iter()
      .any(|(existing, _): &(SubmissionRef, InstalledSubmissionDto)| existing == &submission)
    {
      continue;
    }
    match backend.catalog.cached_update(submission.clone()).await? {
      Some(cached) if now.saturating_sub(cached.checked_at) < UPDATE_CACHE_TTL_SECS => {
        resolved.push((submission, installed, cached.snapshot));
      }
      _ => pending.push((submission, installed)),
    }
  }

  for submission_type in crate::providers::SubmissionType::ALL {
    let matching = pending
      .iter()
      .filter(|(submission, _)| submission.submission_type == submission_type)
      .cloned()
      .collect::<Vec<_>>();
    for batch in matching.chunks(50) {
      let identities = batch
        .iter()
        .map(|(submission, _)| submission.clone())
        .collect::<Vec<_>>();
      match backend
        .client
        .bulk_updates(&identities, &CancellationToken::new())
        .await
      {
        Ok(snapshots) => {
          for ((submission, installed), snapshot) in batch.iter().cloned().zip(snapshots) {
            if let Some(snapshot) = snapshot {
              backend
                .catalog
                .save_cached_update(submission.clone(), snapshot.clone(), now)
                .await?;
              resolved.push((submission, installed, snapshot));
            } else {
              unknown.push(
                submission
                  .to_slug()
                  .map_err(|error| Error::InvalidInput(error.to_string()))?,
              );
            }
          }
        }
        Err(error) => {
          log::warn!("GameBanana bulk update check failed: {error}");
          for (submission, installed) in batch.iter().cloned() {
            if let Some(cached) = backend.catalog.cached_update(submission.clone()).await? {
              resolved.push((submission, installed, cached.snapshot));
            } else {
              unknown.push(
                submission
                  .to_slug()
                  .map_err(|error| Error::InvalidInput(error.to_string()))?,
              );
            }
          }
        }
      }
    }
  }

  let mut updates = Vec::new();
  for (submission, installed, snapshot) in resolved {
    if let Some(updated_at) = detect_update(&snapshot, &installed)
      && let Some(record) = backend.catalog.get(submission).await?
    {
      let mut mod_data = CatalogModDto::from_record(record)?;
      if !policy.apply_to_mod(&mut mod_data)? || !mod_data.downloadable {
        continue;
      }
      updates.push(CatalogUpdateDto {
        r#mod: mod_data,
        updated_at,
        downloads: snapshot
          .files
          .into_iter()
          .map(CatalogDownloadDto::from)
          .collect(),
      });
    }
  }
  Ok(CatalogUpdatesDto { updates, unknown })
}

#[tauri::command]
pub async fn inspect_gamebanana_catalog_state(
  state: State<'_, GameBananaCatalogState>,
) -> Result<CatalogSyncStatusDto, Error> {
  match state.backend() {
    Ok(backend) => inspect_ready_state(&backend, None).await,
    Err(_) => Ok(CatalogSyncStatusDto {
      sync_phase: None,
      sync_percentage: None,
      available: false,
      count: 0,
      stale: true,
      last_incremental_at: None,
      last_full_sync_at: None,
      outcome: None,
      unavailable_reason: state.unavailable_reason(),
    }),
  }
}

#[tauri::command]
pub async fn resolve_legacy_sound_ids(
  state: State<'_, GameBananaCatalogState>,
  ids: Vec<String>,
) -> Result<Option<Vec<String>>, Error> {
  state.backend()?.catalog.legacy_sound_ids(ids).await
}

#[tauri::command]
pub async fn clear_gamebanana_catalog(
  state: State<'_, GameBananaCatalogState>,
) -> Result<(), Error> {
  state.backend()?.clear().await
}

#[tauri::command]
pub async fn invalidate_gamebanana_catalog_state(
  state: State<'_, GameBananaCatalogState>,
) -> Result<(), Error> {
  state.backend()?.catalog.invalidate_sync_state().await
}

async fn submission_files(
  state: &State<'_, GameBananaCatalogState>,
  policy: &State<'_, super::policy::PolicyState>,
  remote_id: &str,
) -> Result<CatalogDownloadsDto, Error> {
  policy.ensure_download_allowed(remote_id)?;
  let backend = state.backend()?;
  let submission = parse_submission(remote_id)?;
  let page = backend
    .client
    .download_page(&submission, &CancellationToken::new())
    .await?;
  if page.is_trashed || page.is_withheld {
    drop_hidden_submission(&backend.catalog, submission).await;
    return Err(Error::ProviderSubmissionUnavailable);
  }
  let downloads = page
    .files
    .into_iter()
    .map(CatalogDownloadDto::from)
    .collect::<Vec<_>>();
  let count = u64::try_from(downloads.len())
    .map_err(|_| Error::ProviderInvalidResponse("too many submission files".to_string()))?;
  Ok(CatalogDownloadsDto { downloads, count })
}

async fn inspect_ready_state(
  backend: &state::CatalogBackend,
  outcome: Option<String>,
) -> Result<CatalogSyncStatusDto, Error> {
  let last_incremental_at = timestamp_state(&backend.catalog, LAST_INCREMENTAL_AT).await?;
  let last_full_sync_at = timestamp_state(&backend.catalog, LAST_FULL_SYNC_AT).await?;
  let (sync_phase, sync_percentage) = backend.sync_progress().await;
  Ok(CatalogSyncStatusDto {
    sync_phase,
    sync_percentage,
    available: true,
    count: backend.catalog.count_visible().await?,
    stale: is_stale(last_incremental_at.or(last_full_sync_at)),
    last_incremental_at,
    last_full_sync_at,
    outcome,
    unavailable_reason: None,
  })
}

async fn catalog_is_stale(
  catalog: &crate::providers::gamebanana::catalog::Catalog,
) -> Result<bool, Error> {
  let last_incremental_at = timestamp_state(catalog, LAST_INCREMENTAL_AT).await?;
  let last_full_sync_at = timestamp_state(catalog, LAST_FULL_SYNC_AT).await?;
  Ok(is_stale(last_incremental_at.or(last_full_sync_at)))
}

async fn timestamp_state(
  catalog: &crate::providers::gamebanana::catalog::Catalog,
  key: &'static str,
) -> Result<Option<u64>, Error> {
  Ok(
    catalog
      .state(key)
      .await?
      .and_then(|value| value.parse().ok()),
  )
}

fn is_stale(timestamp: Option<u64>) -> bool {
  let now = unix_timestamp();
  timestamp.is_none_or(|value| now.saturating_sub(value) >= STALE_AFTER.as_secs())
}

fn unix_timestamp() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap_or_default()
    .as_secs()
}

fn allowed_submission(
  policy: &super::policy::PolicyState,
  remote_id: &str,
) -> Result<SubmissionRef, Error> {
  let submission = parse_submission(remote_id)?;
  if policy
    .unavailable_slugs()?
    .iter()
    .any(|slug| slug == remote_id)
  {
    return Err(Error::InvalidInput(
      "This submission is unavailable by policy".to_string(),
    ));
  }
  Ok(submission)
}

fn parse_submission(remote_id: &str) -> Result<SubmissionRef, Error> {
  let submission = SubmissionRef::parse_slug(remote_id)
    .map_err(|_| Error::ProviderInvalidResponse("invalid submission identity".to_string()))?;
  if submission.provider != crate::providers::SubmissionProvider::Gamebanana {
    return Err(Error::ProviderInvalidResponse(
      "operation requires a GameBanana submission".to_string(),
    ));
  }
  Ok(submission)
}

fn record_from_profile(
  submission: SubmissionRef,
  profile: &crate::providers::gamebanana::Profile,
  normalized: crate::providers::gamebanana::NormalizedSubmission,
) -> CatalogRecord {
  CatalogRecord {
    submission,
    name: normalized.name,
    author: normalized.author,
    author_remote_id: profile
      .submitter
      .as_ref()
      .and_then(|submitter| (submitter.id > 0).then(|| submitter.id.to_string())),
    description: normalized.description,
    profile_url: profile.profile_url.clone(),
    category: normalized.category,
    category_path: normalized.category_path,
    hero: normalized.hero,
    is_audio: normalized.is_audio,
    is_map: normalized.is_map,
    is_nsfw: normalized.is_nsfw,
    is_obsolete: normalized.is_obsolete,
    is_tombstoned: false,
    is_hydrated: true,
    has_files: !profile.files.is_empty(),
    download_count: normalized.download_count,
    likes: normalized.likes,
    images: profile.preview_media.image_urls(),
    thumbnail_url: profile.preview_media.thumbnail_url(),
    remote_added_at: normalized.remote_added_at,
    remote_updated_at: normalized.remote_updated_at,
    files_updated_at: profile
      .files
      .iter()
      .filter_map(|file| file.date_added)
      .max()
      .unwrap_or_default(),
    last_seen_snapshot: None,
    audio_url: profile.preview_media.audio_url(),
    tags: crate::providers::gamebanana::parse_tags(&profile.tags),
    development_state: profile.development_state.clone(),
    completion_percentage: profile.completion_percentage,
    videos: Some(crate::providers::gamebanana::embedded_videos(
      &profile.embedded_media,
    )),
  }
}

fn retain_cached_category(
  normalized: &mut crate::providers::gamebanana::NormalizedSubmission,
  cached: &CatalogRecord,
  has_root: bool,
) {
  if has_root {
    return;
  }
  let Some(first) = normalized.category_path.first() else {
    normalized.category = cached.category.clone();
    normalized.category_path = cached.category_path.clone();
    return;
  };
  let same_leaf = normalized
    .category_path
    .last()
    .zip(cached.category_path.last())
    .is_some_and(|(incoming, existing)| incoming.key == existing.key);
  let mut ancestors = cached.category_path.iter();
  let compatible = normalized.category_path.iter().all(|incoming| {
    ancestors
      .by_ref()
      .any(|existing| existing.key == incoming.key)
  });
  if same_leaf && compatible {
    normalized.category = cached.category.clone();
    normalized.category_path = cached.category_path.clone();
    return;
  }
  // A shared parent proves the missing prefix even when the leaf changed.
  // Descendants after that parent come entirely from the new profile.
  if let Some(position) = cached
    .category_path
    .iter()
    .position(|existing| existing.key == first.key)
    && cached
      .category_path
      .first()
      .is_some_and(|root| root.name == cached.category)
  {
    let mut path = cached.category_path[..position].to_vec();
    path.append(&mut normalized.category_path);
    normalized.category_path = path;
    normalized.category = cached.category.clone();
  }
}

fn sync_outcome_name(outcome: SyncOutcome) -> &'static str {
  match outcome {
    SyncOutcome::Full => "full",
    SyncOutcome::Incremental => "incremental",
    SyncOutcome::Throttled => "throttled",
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::providers::SubmissionType;
  use crate::providers::gamebanana::SubmissionFile;
  use crate::providers::gamebanana::catalog::CatalogCategory;

  fn world_profile() -> crate::providers::gamebanana::Profile {
    serde_json::from_value(serde_json::json!({
      "_idRow": 1,
      "_sName": "World mod",
      "_sProfileUrl": "https://gamebanana.com/mods/1",
      "_aSuperCategory": { "_idRow": 44691, "_sName": "NPCs" },
      "_aCategory": { "_idRow": 44458, "_sName": "Walker" }
    }))
    .unwrap()
  }

  fn license_for(license: &str, checklist: serde_json::Value) -> types::LicenseDto {
    let value = serde_json::json!({
      "_idRow": 1,
      "_sName": "World mod",
      "_sProfileUrl": "https://gamebanana.com/mods/1",
      "_aCategory": { "_idRow": 44458, "_sName": "Walker" },
      "_sLicense": license,
      "_aLicenseChecklist": checklist,
    });
    let profile: crate::providers::gamebanana::Profile = serde_json::from_value(value).unwrap();
    let normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    CatalogModDto::from_profile(&profile, normalized)
      .license
      .unwrap()
  }

  #[test]
  fn only_gamebanana_standard_text_hides_license_terms() {
    let standard = license_for(
      r#"<a rel="license" href="http://creativecommons.org/licenses/by-nc-nd/4.0/"><img alt="Creative Commons License" style="border-width:0" src="https://i.creativecommons.org/l/by-nc-nd/4.0/88x31.png" /></a><br />This work is licensed under a <a rel="license" href="http://creativecommons.org/licenses/by-nc-nd/4.0/">Creative Commons Attribution-NonCommercial-NoDerivs 4.0 Unported License</a>."#,
      serde_json::json!({ "yes": ["Download and install this Mod"], "only_if_same": ["Modify this Mod and distribute the modified Mod on GameBanana"] }),
    );
    assert!(standard.is_standard);
    assert_eq!(standard.terms, None);
    assert_eq!(standard.allowed, ["Download and install this Mod"]);
    assert_eq!(standard.same_license_only.len(), 1);

    let restricted = r#"You may not edit my model unless you've contacted me. <a href="http://creativecommons.org/licenses/by-nc-nd/4.0/">CC BY-NC-ND 4.0</a>"#;
    let custom = license_for(restricted, serde_json::json!([]));
    assert!(!custom.is_standard);
    assert_eq!(custom.terms.as_deref(), Some(restricted));
    assert!(custom.allowed.is_empty());
  }

  #[tokio::test]
  async fn cached_details_retain_profile_videos_and_clear_removed_videos() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("catalog.sqlite3");
    let catalog = Catalog::open(&path, 1).await.unwrap();
    let mut profile = world_profile();
    profile.embedded_media = vec![
      "https://youtube.com/watch?v=Xw0wI89x3fc".to_string(),
      "https://vimeo.com/1203014251/a1b2c3".to_string(),
      "https://unsupported.example/video".to_string(),
    ];
    let submission = SubmissionRef::parse_slug("1").unwrap();
    let normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let fresh = CatalogModDto::from_profile(&profile, normalized.clone());
    catalog
      .upsert_records(vec![record_from_profile(
        submission.clone(),
        &profile,
        normalized.clone(),
      )])
      .await
      .unwrap();
    drop(catalog);

    let catalog = Catalog::open(&path, 1).await.unwrap();
    let saved = catalog.get(submission.clone()).await.unwrap().unwrap();
    let cached = CatalogModDto::from_record(saved.clone()).unwrap();
    let expected = serde_json::to_value(fresh.metadata.unwrap().videos).unwrap();
    assert_eq!(expected.as_array().unwrap().len(), 2);
    assert_eq!(expected[1]["hash"], "a1b2c3");
    assert_eq!(
      serde_json::to_value(cached.metadata.unwrap().videos).unwrap(),
      expected
    );

    // Index and bulk hydration responses don't fetch embedded media.
    for hydrated in [false, true] {
      let mut sparse = saved.clone();
      sparse.is_hydrated = hydrated;
      sparse.videos = None;
      catalog.upsert_records(vec![sparse]).await.unwrap();
      let cached =
        CatalogModDto::from_record(catalog.get(submission.clone()).await.unwrap().unwrap())
          .unwrap();
      assert_eq!(
        serde_json::to_value(cached.metadata.unwrap().videos).unwrap(),
        expected
      );
    }

    profile.embedded_media.clear();
    catalog
      .upsert_records(vec![record_from_profile(
        submission.clone(),
        &profile,
        normalized,
      )])
      .await
      .unwrap();
    let cached =
      CatalogModDto::from_record(catalog.get(submission).await.unwrap().unwrap()).unwrap();
    assert!(cached.metadata.unwrap().videos.is_empty());
  }

  #[test]
  fn withheld_profiles_carry_the_staff_notice_and_cannot_download() {
    let profile: crate::providers::gamebanana::Profile =
      serde_json::from_value(serde_json::json!({
        "_idRow": 734494,
        "_sName": "just for test do not download for now",
        "_sProfileUrl": "https://gamebanana.com/mods/734494",
        "_bIsWithheld": true,
        "_aFiles": [{ "_idRow": 1870999, "_sFile": "deadlock_item2.zip", "_nFilesize": 1 }],
        "_aWithholdNotice": {
          "_tsDateWithheld": 1793465198,
          "_aRulesViolated": [{ "_sCode": "R.17: Nonsense", "_sName": "Nonsense" }],
          "_sNotes": "<p>Submission lacks context.</p>",
          "_aWithholder": {
            "_sName": "TheLastFriendly",
            "_sProfileUrl": "https://gamebanana.com/members/4514086"
          }
        }
      }))
      .unwrap();
    let normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let dto = CatalogModDto::from_profile(&profile, normalized);

    assert!(!dto.downloadable);
    let notice = dto.withheld.unwrap();
    assert_eq!(notice.rules[0].code, "R.17");
    assert_eq!(notice.rules[0].name, "Nonsense");
    assert_eq!(notice.notes, "<p>Submission lacks context.</p>");
    assert_eq!(notice.withheld_by.as_deref(), Some("TheLastFriendly"));
    assert_eq!(notice.withheld_at, Some(1793465198));
  }

  #[test]
  fn sparse_details_keep_cached_world_ancestors_for_the_same_leaf() {
    let profile = world_profile();
    let mut normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let mut cached = record_from_profile(
      SubmissionRef::parse_slug("1").unwrap(),
      &profile,
      normalized.clone(),
    );
    cached.category = "Model Replacement".to_string();
    cached.category_path.insert(
      0,
      CatalogCategory {
        key: "mod:33154".to_string(),
        name: "Model Replacement".to_string(),
      },
    );
    retain_cached_category(&mut normalized, &cached, false);
    assert_eq!(normalized.category, "Model Replacement");
    assert_eq!(normalized.category_path, cached.category_path);

    normalized.category_path.clear();
    normalized.category = "Other/Misc".to_string();
    retain_cached_category(&mut normalized, &cached, false);
    assert_eq!(normalized.category_path, cached.category_path);
    assert_eq!(normalized.category, "Model Replacement");
  }

  #[test]
  fn reassigned_details_replace_cached_category_metadata() {
    let profile = world_profile();
    let mut normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let cached = record_from_profile(
      SubmissionRef::parse_slug("1").unwrap(),
      &profile,
      normalized.clone(),
    );
    normalized.category = "HUD".to_string();
    normalized.category_path = vec![CatalogCategory {
      key: "mod:999".to_string(),
      name: "HUD".to_string(),
    }];
    let reassigned = normalized.clone();
    retain_cached_category(&mut normalized, &cached, false);
    assert_eq!(normalized, reassigned);

    normalized.category = "Model Replacement".to_string();
    let authoritative = normalized.clone();
    retain_cached_category(&mut normalized, &cached, true);
    assert_eq!(normalized, authoritative);
  }

  #[test]
  fn details_reuse_proven_ancestors_when_the_leaf_changes() {
    let profile = world_profile();
    let mut normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let mut cached = record_from_profile(
      SubmissionRef::parse_slug("1").unwrap(),
      &profile,
      normalized.clone(),
    );
    cached.category = "Model Replacement".to_string();
    cached.category_path.insert(
      0,
      CatalogCategory {
        key: "mod:33154".to_string(),
        name: "Model Replacement".to_string(),
      },
    );
    let leaf = normalized.category_path.last_mut().unwrap();
    leaf.key = "mod:44688".to_string();
    leaf.name = "Guardian".to_string();

    retain_cached_category(&mut normalized, &cached, false);

    assert_eq!(normalized.category, "Model Replacement");
    let keys = normalized
      .category_path
      .iter()
      .map(|category| category.key.as_str())
      .collect::<Vec<_>>();
    assert_eq!(keys, ["mod:33154", "mod:44691", "mod:44688"]);
    assert_eq!(normalized.category_path.last().unwrap().name, "Guardian");
  }

  #[test]
  fn details_keep_new_ancestry_and_trust_conflicting_parents() {
    let profile = world_profile();
    let mut normalized = normalize_profile(&profile, SubmissionType::Mod).unwrap();
    let mut cached = record_from_profile(
      SubmissionRef::parse_slug("1").unwrap(),
      &profile,
      normalized.clone(),
    );
    cached.category = "Model Replacement".to_string();
    cached.category_path[0] = CatalogCategory {
      key: "mod:33154".to_string(),
      name: "Model Replacement".to_string(),
    };
    let source = normalized.clone();
    retain_cached_category(&mut normalized, &cached, false);
    assert_eq!(
      normalized, source,
      "Equal-length cached paths must not erase incoming parents"
    );

    cached
      .category_path
      .insert(1, source.category_path[0].clone());
    normalized.category = "HUD".to_string();
    normalized.category_path[0] = CatalogCategory {
      key: "mod:999".to_string(),
      name: "HUD".to_string(),
    };
    let reassigned = normalized.clone();
    retain_cached_category(&mut normalized, &cached, false);
    assert_eq!(
      normalized, reassigned,
      "A shared leaf must not preserve a conflicting old parent"
    );
  }

  fn file(id: u64, date_added: i64) -> SubmissionFile {
    SubmissionFile {
      id,
      name: format!("file-{id}.zip"),
      size: 0,
      date_added: Some(date_added),
      download_url: String::new(),
      md5: None,
      description: None,
      is_archived: false,
    }
  }

  fn installed(installed_at: i64, selected: &[&str]) -> InstalledSubmissionDto {
    InstalledSubmissionDto {
      remote_id: "Mod-1".into(),
      installed_at,
      selected_file_ids: selected.iter().map(|id| (*id).to_string()).collect(),
      selected_file_names: selected.iter().map(|id| format!("file-{id}.zip")).collect(),
    }
  }

  fn renamed(mut file: SubmissionFile, name: &str) -> SubmissionFile {
    file.name = name.into();
    file
  }

  fn snapshot(remote_updated_at: i64, files: Vec<SubmissionFile>) -> UpdateSnapshot {
    UpdateSnapshot {
      remote_updated_at,
      files,
    }
  }

  #[test]
  fn new_optional_file_does_not_flag_selected_install() {
    let snapshot = snapshot(300, vec![file(1, 100), file(2, 300)]);
    assert_eq!(detect_update(&snapshot, &installed(200, &["1"])), None);
  }

  #[test]
  fn newer_selected_file_flags_update() {
    let snapshot = snapshot(300, vec![file(1, 300), file(2, 100)]);
    assert_eq!(detect_update(&snapshot, &installed(200, &["1"])), Some(300));
  }

  #[test]
  fn renamed_lone_file_flags_update() {
    let mut installed = installed(200, &["1"]);
    installed.selected_file_names = vec!["unstoppable_6860.zip".into()];
    let snapshot = snapshot(300, vec![renamed(file(2, 300), "unstoppable_6861.zip")]);
    assert_eq!(detect_update(&snapshot, &installed), Some(300));
  }

  #[test]
  fn archived_selected_file_without_replacement_does_not_flag() {
    let snapshot = snapshot(300, vec![file(2, 100), file(3, 300)]);
    assert_eq!(detect_update(&snapshot, &installed(200, &["1"])), None);
  }

  #[test]
  fn versioned_replacement_ignores_other_variants_and_archived_uploads() {
    let mut installed = installed(200, &["1"]);
    installed.selected_file_names = vec!["hud_blue_v1_1.zip".into()];
    let mut archived = renamed(file(2, 300), "hud_blue_v2_1.zip");
    archived.is_archived = true;
    let mut snapshot = snapshot(
      400,
      vec![
        archived,
        renamed(file(3, 400), "hud_red_v2_1.zip"),
        renamed(file(4, 400), "hud_blue_v2_2.zip"),
      ],
    );
    assert_eq!(detect_update(&snapshot, &installed), None);
    snapshot
      .files
      .push(renamed(file(5, 350), "hud_blue_v3.1_1.zip"));
    assert_eq!(detect_update(&snapshot, &installed), Some(350));
  }

  #[test]
  fn reupload_with_same_base_name_flags_update() {
    let mut installed = installed(200, &["1"]);
    installed.selected_file_names = vec!["Pack_1a2b3.zip".into()];
    let snapshot = snapshot(
      300,
      vec![renamed(file(2, 300), "pack_4c5d6.zip"), file(3, 100)],
    );
    assert_eq!(detect_update(&snapshot, &installed), Some(300));
  }

  #[test]
  fn install_without_file_ids_uses_any_change() {
    let snapshot = snapshot(250, vec![file(1, 100)]);
    assert_eq!(detect_update(&snapshot, &installed(200, &[])), Some(250));
    assert_eq!(detect_update(&snapshot, &installed(300, &[])), None);
  }
}
