use crate::errors::Error;
use crate::providers::native_sources::{
  NativeSourceManager, fetch_json, raster_data_url, validate_source_url,
};
use serde::{Deserialize, Serialize};
use std::sync::{LazyLock, Mutex};
use tauri::State;
use ts_rs::TS;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BuilderSite {
  pub id: String,
  pub name: String,
  pub homepage: String,
  pub origins: Vec<String>,
  pub descriptor_url: Option<String>,
  pub description: Option<String>,
  pub icon_url: Option<String>,
  pub preview_image_urls: Vec<String>,
}

pub static FORGE: LazyLock<BuilderSite> = LazyLock::new(|| BuilderSite {
  id: "deadlockforge".into(),
  name: "DeadlockForge".into(),
  homepage: "https://deadlockforge.net".into(),
  origins: vec![
    "https://deadlockforge.net".into(),
    "https://www.deadlockforge.net".into(),
  ],
  descriptor_url: None,
  description: None,
  icon_url: None,
  preview_image_urls: vec![],
});

#[derive(Deserialize, TS)]
#[ts(export)]
pub struct BuilderGrant {
  pub id: String,
  pub origins: Vec<String>,
}

impl BuilderSite {
  pub fn granted_by(&self, grants: &[BuilderGrant]) -> bool {
    grants
      .iter()
      .any(|grant| grant.id == self.id && grant.origins == self.origins)
  }

  pub fn conflicts_with(&self, other: &Self) -> bool {
    self.id == other.id
      || self
        .origins
        .iter()
        .any(|origin| other.origins.contains(origin))
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Descriptor {
  schema_version: u32,
  protocol_version: u32,
  id: String,
  name: String,
  homepage: String,
  description: Option<String>,
  icon_url: Option<String>,
  #[serde(default)]
  preview_image_urls: Vec<String>,
}

fn valid_id(id: &str) -> bool {
  (1..=64).contains(&id.len())
    && !id.starts_with('-')
    && id
      .bytes()
      .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

fn valid_text(value: &str, max: usize) -> bool {
  !value.trim().is_empty()
    && value.chars().count() <= max
    && !value
      .chars()
      .any(|c| c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
}

impl Descriptor {
  fn validate(self, url: &reqwest::Url) -> Result<BuilderSite, Error> {
    let invalid = || Error::InvalidInput("Invalid browser builder descriptor".into());
    if self.schema_version != 1
      || self.protocol_version != 1
      || !valid_id(&self.id)
      || !valid_text(&self.name, 80)
      || self
        .description
        .as_ref()
        .is_some_and(|s| !valid_text(s, 300))
      || self.preview_image_urls.len() > 3
    {
      return Err(invalid());
    }
    let resolve = |value: &str, image: bool| -> Result<String, Error> {
      let resource = validate_source_url(value, false)?;
      if resource.origin() != url.origin()
        || value.len() > 2048
        || (image
          && ![".png", ".jpg", ".jpeg", ".gif", ".webp"]
            .iter()
            .any(|ext| resource.path().to_ascii_lowercase().ends_with(ext)))
      {
        return Err(invalid());
      }
      Ok(resource.to_string())
    };
    let site = BuilderSite {
      id: self.id,
      name: self.name,
      homepage: resolve(&self.homepage, false)?,
      origins: vec![url.origin().ascii_serialization()],
      descriptor_url: Some(url.to_string()),
      description: self.description,
      icon_url: self
        .icon_url
        .map(|value| resolve(&value, true))
        .transpose()?,
      preview_image_urls: self
        .preview_image_urls
        .iter()
        .map(|value| resolve(value, true))
        .collect::<Result<_, _>>()?,
    };
    if site.conflicts_with(&FORGE) {
      return Err(invalid());
    }
    Ok(site)
  }
}

#[tauri::command]
pub async fn builder_image(url: String) -> Result<String, Error> {
  let resource = validate_source_url(&url, false)?;
  raster_data_url(resource.as_str(), false).await
}

#[tauri::command]
pub async fn preview_builder_site(descriptor_url: String) -> Result<BuilderSite, Error> {
  let url = validate_source_url(&descriptor_url, false)?;
  if url.as_str().len() > 2048 || url.query().is_some() || descriptor_url.contains('#') {
    return Err(Error::InvalidInput(
      "Expected a public builder descriptor URL without query or fragment".into(),
    ));
  }
  fetch_json::<Descriptor>(&url, false).await?.validate(&url)
}

#[tauri::command]
pub async fn add_builder_site(
  state: State<'_, NativeSourceManager>,
  preview: BuilderSite,
) -> Result<(), Error> {
  let url = preview
    .descriptor_url
    .clone()
    .ok_or_else(|| Error::InvalidInput("Missing descriptor".into()))?;
  let site = preview_builder_site(url).await?;
  if site != preview {
    return Err(Error::InvalidInput("Builder changed after preview".into()));
  }
  state.add_builder(site).await
}

#[tauri::command]
pub async fn list_builder_sites(
  state: State<'_, NativeSourceManager>,
) -> Result<Vec<BuilderSite>, Error> {
  Ok(state.builder_sites().await)
}

pub fn launch_id(path: &str) -> Option<&str> {
  match path {
    "//forge/launch" => Some("deadlockforge"),
    _ => path
      .strip_prefix("//builders/launch?id=")
      .filter(|id| valid_id(id)),
  }
}

// A cold launch reaches Rust before the window can read the local registry.
static PENDING: Mutex<Vec<String>> = Mutex::new(Vec::new());

pub fn queue_launch(id: &str) -> bool {
  let Ok(mut pending) = PENDING.lock() else {
    return false;
  };
  if pending.len() >= 32 || pending.iter().any(|item| item == id) {
    return false;
  }
  pending.push(id.into());
  true
}

fn resolve_launches(ids: Vec<String>, sites: &[BuilderSite]) -> Vec<BuilderSite> {
  ids
    .into_iter()
    .filter_map(|id| sites.iter().find(|site| site.id == id).cloned())
    .collect()
}

#[tauri::command]
pub async fn take_builder_launches(
  state: State<'_, NativeSourceManager>,
) -> Result<Vec<BuilderSite>, Error> {
  let sites = state.builder_sites().await;
  let ids = PENDING
    .lock()
    .map(|mut queue| std::mem::take(&mut *queue))
    .unwrap_or_default();
  Ok(resolve_launches(ids, &sites))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn preview(json: serde_json::Value) -> Result<BuilderSite, Error> {
    let url = validate_source_url("https://build.example.org/builder.json", false)?;
    serde_json::from_value::<Descriptor>(json)
      .map_err(|_| Error::InvalidInput("descriptor".into()))?
      .validate(&url)
  }

  fn sample() -> serde_json::Value {
    serde_json::json!({"schemaVersion":1,"protocolVersion":1,"id":"example","name":"Example","homepage":"https://build.example.org/editor"})
  }

  #[test]
  fn built_in_origins_are_distinct_canonical_https_origins() {
    let mut origins = std::collections::HashSet::new();
    for origin in &FORGE.origins {
      let url = validate_source_url(origin, false).unwrap();
      assert_eq!(url.origin().ascii_serialization(), *origin);
      assert!(origins.insert(origin));
      assert!(
        serde_json::from_value::<Descriptor>(sample())
          .unwrap()
          .validate(&url)
          .is_err()
      );
    }
    assert!(origins.contains(&FORGE.homepage));
  }

  #[tokio::test]
  async fn an_unreadable_catalog_preserves_forge_and_blocks_writes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("sources.json");
    std::fs::write(&path, "broken").unwrap();
    let manager = NativeSourceManager::open(path.clone()).unwrap();
    assert_eq!(
      manager.builder_sites().await.as_slice(),
      std::slice::from_ref(&*FORGE)
    );
    assert!(
      manager
        .add_builder(preview(sample()).unwrap())
        .await
        .is_err()
    );
    assert_eq!(std::fs::read_to_string(path).unwrap(), "broken");
  }

  #[test]
  fn rejects_unsupported_or_cross_origin_descriptors() {
    for (field, value) in [
      ("protocolVersion", serde_json::json!(2)),
      ("id", serde_json::json!("deadlockforge")),
      ("origins", serde_json::json!(["https://other.example.org"])),
      ("homepage", serde_json::json!("https://other.example.org")),
      (
        "iconUrl",
        serde_json::json!("https://build.example.org/a.svg"),
      ),
      (
        "previewImageUrls",
        serde_json::json!(["https://other.example.org/a.png"]),
      ),
    ] {
      let mut doc = sample();
      doc[field] = value;
      assert!(preview(doc).is_err(), "{field}");
    }
  }

  #[test]
  fn launch_links_only_select_enrolled_builders() {
    assert_eq!(
      launch_id("//builders/launch?id=deadlockforge"),
      launch_id("//forge/launch")
    );
    assert!(launch_id("//forge/launch-other").is_none());
    assert!(launch_id("//builders/launch?id=deadlockforge&origin=https://example.com").is_none());
    let site = preview(sample()).unwrap();
    assert_eq!(site.origins, ["https://build.example.org"]);
    assert_eq!(
      resolve_launches(
        vec!["unknown".into(), "example".into()],
        std::slice::from_ref(&site)
      ),
      vec![site]
    );
  }

  #[tokio::test]
  async fn enrollment_survives_restart_and_removal_does_not_remove_forge() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("sources.json");
    std::fs::write(&path, r#"{"sources":{}}"#).unwrap();
    let manager = NativeSourceManager::open(path.clone()).unwrap();
    let site = preview(sample()).unwrap();
    manager.add_builder(site.clone()).await.unwrap();
    let manager = NativeSourceManager::open(path.clone()).unwrap();
    let sites = manager.builder_sites().await;
    assert_eq!(sites, [FORGE.clone(), site.clone()]);
    assert!(
      manager
        .add_builder(BuilderSite {
          id: "copy".into(),
          ..site.clone()
        })
        .await
        .is_err()
    );
    assert!(
      manager
        .add_builder(BuilderSite {
          origins: vec!["https://other.example.org".into()],
          ..site.clone()
        })
        .await
        .is_err()
    );
    manager.remove_builder(&site).await.unwrap();
    let manager = NativeSourceManager::open(path).unwrap();
    assert_eq!(
      manager.builder_sites().await.as_slice(),
      std::slice::from_ref(&*FORGE)
    );
  }
}
