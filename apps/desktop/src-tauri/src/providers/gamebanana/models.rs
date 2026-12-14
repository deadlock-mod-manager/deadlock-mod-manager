use crate::providers::{SubmissionProvider, SubmissionRef, SubmissionType};
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize, Default)]
pub struct PageMetadata {
  #[serde(rename = "_nRecordCount", default)]
  pub record_count: u64,
  #[serde(rename = "_nPerpage", default)]
  pub per_page: u32,
  #[serde(rename = "_bIsComplete", default)]
  pub is_complete: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct IndexPage {
  #[serde(rename = "_aMetadata", default)]
  pub metadata: PageMetadata,
  #[serde(rename = "_aRecords")]
  pub records: Vec<serde_json::Value>,
}

impl IndexPage {
  pub fn valid_records(&self) -> Vec<IndexSubmission> {
    self
      .records
      .iter()
      .filter_map(|record| serde_json::from_value(record.clone()).ok())
      .filter(IndexSubmission::is_valid)
      .collect()
  }
}

#[derive(Debug, Clone, Deserialize)]
pub struct IndexSubmission {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sModelName")]
  pub model_name: String,
  #[serde(rename = "_sName")]
  pub name: String,
  #[serde(rename = "_sProfileUrl")]
  #[serde(default)]
  pub profile_url: String,
  #[serde(rename = "_tsDateAdded", default)]
  pub date_added: Option<i64>,
  #[serde(rename = "_tsDateModified", default)]
  pub date_modified: Option<i64>,
  #[serde(rename = "_aSubmitter", default)]
  pub submitter: Option<Submitter>,
  #[serde(rename = "_aRootCategory", default)]
  pub root_category: Option<Category>,
  #[serde(rename = "_aSubCategory", default)]
  pub sub_category: Option<Category>,
  #[serde(rename = "_bHasFiles", default)]
  pub has_files: bool,
  #[serde(rename = "_bIsObsolete", default)]
  pub is_obsolete: bool,
  #[serde(rename = "_nLikeCount", default)]
  pub likes: u64,
  #[serde(rename = "_aPreviewMedia", default)]
  pub preview_media: PreviewMedia,
  #[serde(rename = "_sInitialVisibility", default, deserialize_with = "lenient")]
  pub initial_visibility: Option<String>,
  #[serde(rename = "_aTags", default, deserialize_with = "deserialize_tags")]
  pub tags: Vec<Tag>,
  #[serde(rename = "_sDevelopmentState", default, deserialize_with = "lenient")]
  pub development_state: Option<String>,
  #[serde(
    rename = "_iCompletionPercentage",
    default,
    deserialize_with = "deserialize_percentage"
  )]
  pub completion_percentage: Option<u8>,
}

impl IndexSubmission {
  fn is_valid(&self) -> bool {
    self.id > 0
      && matches!(self.model_name.as_str(), "Mod" | "Sound" | "Wip")
      && !self.name.trim().is_empty()
      && (self.profile_url.is_empty() || self.profile_url.starts_with("https://gamebanana.com/"))
  }
}

impl IndexPage {
  pub fn empty() -> Self {
    Self {
      metadata: PageMetadata {
        record_count: 0,
        per_page: 0,
        is_complete: true,
      },
      records: Vec::new(),
    }
  }

  pub fn valid_collections(&self) -> Vec<IndexCollection> {
    self
      .records
      .iter()
      .filter_map(|record| serde_json::from_value(record.clone()).ok())
      .filter(IndexCollection::is_valid)
      .collect()
  }

  /// Collection items in collection order, skipping anything that isn't a mod, sound, or WIP.
  pub fn collection_items(&self) -> Vec<SubmissionRef> {
    self
      .valid_records()
      .into_iter()
      .filter_map(|record| {
        let submission_type = match record.model_name.as_str() {
          "Mod" => SubmissionType::Mod,
          "Sound" => SubmissionType::Sound,
          "Wip" => SubmissionType::Wip,
          _ => return None,
        };
        Some(SubmissionRef {
          provider: SubmissionProvider::Gamebanana,
          submission_type,
          submission_id: record.id.to_string(),
        })
      })
      .collect()
  }
}

#[derive(Debug, Clone, Deserialize)]
pub struct IndexCollection {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sModelName")]
  pub model_name: String,
  #[serde(rename = "_sName")]
  pub name: String,
  #[serde(rename = "_sProfileUrl", default)]
  pub profile_url: String,
  #[serde(rename = "_tsDateAdded", default)]
  pub date_added: Option<i64>,
  #[serde(rename = "_tsDateModified", default)]
  pub date_modified: Option<i64>,
  #[serde(rename = "_aSubmitter", default, deserialize_with = "lenient")]
  pub submitter: Option<Submitter>,
  #[serde(rename = "_aPreviewMedia", default)]
  pub preview_media: PreviewMedia,
  #[serde(rename = "_nItemCount", default)]
  pub item_count: u64,
  // GameBanana omits the like count when it is zero.
  #[serde(rename = "_nLikeCount", default)]
  pub likes: u64,
  #[serde(rename = "_bHasContentRatings", default)]
  pub has_content_ratings: bool,
  #[serde(rename = "_bIsPrivate", default)]
  pub is_private: bool,
}

impl IndexCollection {
  fn is_valid(&self) -> bool {
    self.id > 0
      && self.model_name == "Collection"
      && !self.is_private
      && !self.name.trim().is_empty()
      && (self.profile_url.is_empty() || self.profile_url.starts_with("https://gamebanana.com/"))
  }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CollectionDescription {
  pub description: String,
  pub text: String,
}

impl CollectionDescription {
  /// Parses a `Core/Item/Data` response for `description,text`. A single item comes back
  /// as a flat field array, several as an array of them; missing items are error objects.
  pub fn parse_many(value: serde_json::Value, requested: usize) -> Vec<Option<Self>> {
    let entries = match value {
      serde_json::Value::Array(values)
        if requested == 1 && values.first().is_some_and(serde_json::Value::is_string) =>
      {
        vec![serde_json::Value::Array(values)]
      }
      serde_json::Value::Array(values) => values,
      value => vec![value],
    };
    entries
      .into_iter()
      .map(|entry| {
        let fields = entry.as_array()?;
        Some(Self {
          description: fields.first()?.as_str()?.to_string(),
          text: fields.get(1)?.as_str().unwrap_or_default().to_string(),
        })
      })
      .collect()
  }
}

// Display-only Index fields must not discard the whole record when their shape is unexpected.
fn lenient<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
  D: serde::Deserializer<'de>,
  T: serde::de::DeserializeOwned,
{
  let value = serde_json::Value::deserialize(deserializer)?;
  Ok(serde_json::from_value(value).ok())
}

// GameBanana serializes PHP arrays as either JSON arrays or objects.
fn deserialize_tags<'de, D>(deserializer: D) -> Result<Vec<Tag>, D::Error>
where
  D: serde::Deserializer<'de>,
{
  let entries = match serde_json::Value::deserialize(deserializer)? {
    serde_json::Value::Array(entries) => entries,
    serde_json::Value::Object(entries) => entries.into_iter().map(|(_, entry)| entry).collect(),
    _ => Vec::new(),
  };
  Ok(
    entries
      .into_iter()
      .filter_map(|entry| serde_json::from_value(entry).ok())
      .collect(),
  )
}

/// GameBanana fills in a new file's checksum a moment after upload, and a
/// response cached in that window reports it as `""`. That means "not known
/// yet", not a checksum every download would fail against.
fn deserialize_md5<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
  D: serde::Deserializer<'de>,
{
  let value = Option::<String>::deserialize(deserializer)?;
  Ok(value.filter(|md5| !md5.trim().is_empty()))
}

fn deserialize_percentage<'de, D>(deserializer: D) -> Result<Option<u8>, D::Error>
where
  D: serde::Deserializer<'de>,
{
  let value = Option::<serde_json::Value>::deserialize(deserializer)?;
  Ok(
    value
      .as_ref()
      .and_then(serde_json::Value::as_u64)
      .and_then(|percentage| u8::try_from(percentage.min(100)).ok()),
  )
}

#[derive(Debug, Clone, Deserialize)]
pub struct GameRef {
  #[serde(rename = "_idRow", default)]
  pub id: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Category {
  #[serde(rename = "_idRow", default)]
  pub remote_id: u64,
  #[serde(rename = "_sName", default)]
  pub name: String,
  #[serde(rename = "_sProfileUrl", default)]
  pub profile_url: String,
}

impl Category {
  /// Index records name categories without `_idRow`; the id is in the profile URL.
  pub fn id(&self) -> Option<u64> {
    if self.remote_id > 0 {
      return Some(self.remote_id);
    }
    let (_, id) = self.profile_url.rsplit_once("/cats/")?;
    id.trim_end_matches('/').parse().ok().filter(|id| *id > 0)
  }
}

/// One entry of `{Model}/Categories`, which lists a single level of the tree.
#[derive(Debug, Clone, Deserialize)]
pub struct CategoryListing {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sName", default)]
  pub name: String,
  #[serde(rename = "_nCategoryCount", default)]
  pub category_count: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Submitter {
  #[serde(rename = "_idRow", default)]
  pub id: u64,
  #[serde(rename = "_sName", default)]
  pub name: String,
  #[serde(rename = "_sAvatarUrl", default, deserialize_with = "lenient")]
  pub avatar_url: Option<String>,
  #[serde(rename = "_aDonationMethods", default)]
  pub donation_methods: Vec<DonationMethod>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DonationMethod {
  #[serde(rename = "_sTitle", default)]
  pub title: String,
  #[serde(rename = "_sValue", default)]
  pub value: String,
  #[serde(rename = "_bIsUrl", default)]
  pub is_url: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum Tag {
  Text(String),
  Label {
    #[serde(rename = "_sTitle", default)]
    title: String,
    #[serde(rename = "_sValue", default)]
    value: String,
  },
}

#[derive(Debug, Clone, Deserialize)]
pub struct PreviewImage {
  #[serde(rename = "_sBaseUrl", default)]
  pub base_url: String,
  #[serde(rename = "_sFile", default)]
  pub file: String,
  /// 530px-wide rendition. GameBanana only provides it for the cover image,
  /// and points it at the original when the upload is already that small.
  #[serde(rename = "_sFile530", default)]
  pub file_530: Option<String>,
}

impl PreviewImage {
  pub fn url(&self) -> Option<String> {
    self.file_url(&self.file)
  }

  fn file_url(&self, file: &str) -> Option<String> {
    if !self.base_url.starts_with("https://") || file.is_empty() {
      return None;
    }
    Some(format!(
      "{}/{}",
      self.base_url.trim_end_matches('/'),
      file.trim_start_matches('/')
    ))
  }
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct PreviewMetadata {
  #[serde(rename = "_sAudioUrl", default)]
  pub audio_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct PreviewMedia {
  #[serde(rename = "_aImages", default)]
  pub images: Vec<PreviewImage>,
  #[serde(rename = "_aMetadata", default)]
  pub metadata: PreviewMetadata,
}

impl PreviewMedia {
  pub fn image_urls(&self) -> Vec<String> {
    self.images.iter().filter_map(PreviewImage::url).collect()
  }

  /// Card-sized rendition of the cover image; full-size screenshots are
  /// several hundred KB each and only the detail gallery needs them.
  pub fn thumbnail_url(&self) -> Option<String> {
    let cover = self.images.first()?;
    cover
      .file_530
      .as_deref()
      .and_then(|file| cover.file_url(file))
  }

  pub fn audio_url(&self) -> Option<String> {
    self
      .metadata
      .audio_url
      .clone()
      .filter(|url| url.starts_with("https://"))
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubmissionFile {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sFile", default)]
  pub name: String,
  #[serde(rename = "_nFilesize", default)]
  pub size: u64,
  #[serde(rename = "_tsDateAdded", default)]
  pub date_added: Option<i64>,
  #[serde(rename = "_sDownloadUrl", default)]
  pub download_url: String,
  #[serde(
    rename = "_sMd5Checksum",
    default,
    deserialize_with = "deserialize_md5"
  )]
  pub md5: Option<String>,
  #[serde(rename = "_sDescription", default)]
  pub description: Option<String>,
  #[serde(rename = "_bIsArchived", default)]
  pub is_archived: bool,
}

// A malformed file must not hide other usable downloads in the response.
fn deserialize_files<'de, D>(deserializer: D) -> Result<Vec<SubmissionFile>, D::Error>
where
  D: serde::Deserializer<'de>,
{
  let entries = Vec::<serde_json::Value>::deserialize(deserializer)?;
  Ok(parse_file_entries(entries))
}

fn parse_file_entries(entries: Vec<serde_json::Value>) -> Vec<SubmissionFile> {
  let total = entries.len();
  let files = entries
    .into_iter()
    .filter_map(|entry| serde_json::from_value::<SubmissionFile>(entry).ok())
    .filter(|file| file.id > 0)
    .collect::<Vec<_>>();
  if files.len() < total {
    log::warn!(
      "GameBanana returned {} malformed file entries out of {total}",
      total - files.len()
    );
  }
  files
}

#[derive(Debug, Clone, Deserialize)]
pub struct MemberProfile {
  #[serde(rename = "_sName")]
  pub name: String,
  #[serde(rename = "_sAvatarUrl", default)]
  pub avatar_url: Option<String>,
  #[serde(rename = "_sProfileUrl")]
  pub profile_url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Profile {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sName", default)]
  pub name: String,
  #[serde(rename = "_sText", default)]
  pub text: String,
  #[serde(rename = "_sDescription", default)]
  pub description: String,
  #[serde(rename = "_sProfileUrl", default)]
  pub profile_url: String,
  #[serde(rename = "_tsDateAdded", default)]
  pub date_added: Option<i64>,
  #[serde(rename = "_tsDateModified", default)]
  pub date_modified: Option<i64>,
  #[serde(rename = "_nDownloadCount", default)]
  pub download_count: u64,
  #[serde(rename = "_nLikeCount", default)]
  pub likes: u64,
  #[serde(rename = "_bIsPrivate", default)]
  pub is_private: bool,
  #[serde(rename = "_bIsTrashed", default)]
  pub is_trashed: bool,
  #[serde(rename = "_bIsWithheld", default)]
  pub is_withheld: bool,
  #[serde(rename = "_bIsObsolete", default)]
  pub is_obsolete: bool,
  #[serde(rename = "_sInitialVisibility", default)]
  pub initial_visibility: String,
  #[serde(rename = "_aContentRatings", default)]
  pub content_ratings: BTreeMap<String, String>,
  #[serde(rename = "_aTags", default, deserialize_with = "deserialize_tags")]
  pub tags: Vec<Tag>,
  #[serde(rename = "_aCategory", default)]
  pub category: Option<Category>,
  #[serde(rename = "_aSuperCategory", default)]
  pub super_category: Option<Category>,
  #[serde(rename = "_aRootCategory", default)]
  pub root_category: Option<Category>,
  #[serde(rename = "_aSubmitter", default)]
  pub submitter: Option<Submitter>,
  #[serde(rename = "_aPreviewMedia", default)]
  pub preview_media: PreviewMedia,
  #[serde(rename = "_aFiles", default, deserialize_with = "deserialize_files")]
  pub files: Vec<SubmissionFile>,
  #[serde(rename = "_aRequirements", default)]
  pub requirements: Vec<Vec<String>>,
  #[serde(rename = "_aGame", default)]
  pub game: Option<GameRef>,
  /// Video page links (YouTube, Vimeo) shown on the submission page
  #[serde(rename = "_aEmbeddedMedia", default)]
  pub embedded_media: Vec<String>,
  #[serde(rename = "_sDevelopmentState", default)]
  pub development_state: Option<String>,
  #[serde(
    rename = "_iCompletionPercentage",
    default,
    deserialize_with = "deserialize_percentage"
  )]
  pub completion_percentage: Option<u8>,
  #[serde(rename = "_aWithholdNotice", default, deserialize_with = "lenient")]
  pub withhold_notice: Option<WithholdNotice>,
  /// The author's note on an obsolete submission.
  #[serde(rename = "_sObsolescenceNotice", default)]
  pub obsolescence_notice: Option<String>,
  /// The author's license terms as GameBanana HTML.
  #[serde(rename = "_sLicense", default)]
  pub license: String,
  #[serde(rename = "_aLicenseChecklist", default, deserialize_with = "lenient")]
  pub license_checklist: Option<LicenseChecklist>,
}

/// GameBanana's permission checklist. Each list holds GameBanana's own wording,
/// such as "Redistribute this Mod on other sites".
#[derive(Debug, Clone, Default, Deserialize)]
pub struct LicenseChecklist {
  #[serde(default)]
  pub yes: Vec<String>,
  #[serde(default)]
  pub ask: Vec<String>,
  /// Allowed when the result keeps this license.
  #[serde(default)]
  pub only_if_same: Vec<String>,
  #[serde(default)]
  pub no: Vec<String>,
}

/// Why GameBanana staff withheld a submission. `_sNotes` is staff-written HTML.
#[derive(Debug, Clone, Deserialize)]
pub struct WithholdNotice {
  #[serde(rename = "_tsDateWithheld", default)]
  pub date_withheld: Option<i64>,
  #[serde(rename = "_aRulesViolated", default)]
  pub rules_violated: Vec<WithholdRule>,
  #[serde(rename = "_sNotes", default)]
  pub notes: String,
  #[serde(rename = "_aWithholder", default, deserialize_with = "lenient")]
  pub withholder: Option<MemberProfile>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct WithholdRule {
  /// Like `R.17: Nonsense`.
  #[serde(rename = "_sCode", default)]
  pub code: String,
  #[serde(rename = "_sName", default)]
  pub name: String,
}

impl Profile {
  /// Private, withheld, and trashed submissions still serve a profile, but GameBanana
  /// hides them from everyone except their owner.
  pub fn is_hidden(&self) -> bool {
    self.is_private || self.is_withheld || self.is_trashed
  }
}

#[derive(Debug, Clone, Deserialize)]
pub struct DownloadPage {
  #[serde(rename = "_bIsTrashed", default)]
  pub is_trashed: bool,
  #[serde(rename = "_bIsWithheld", default)]
  pub is_withheld: bool,
  #[serde(rename = "_aFiles", default, deserialize_with = "deserialize_files")]
  pub files: Vec<SubmissionFile>,
  // Superseded files the author archived; still downloadable and still listed on the profile.
  #[serde(
    rename = "_aArchivedFiles",
    default,
    deserialize_with = "deserialize_files"
  )]
  pub archived_files: Vec<SubmissionFile>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FileserverPage {
  #[serde(rename = "_aRecords", default)]
  pub records: Vec<FileserverRecord>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FileserverRecord {
  #[serde(rename = "_idRow")]
  pub id: u64,
  #[serde(rename = "_sDomain", default)]
  pub domain: String,
  #[serde(rename = "_sState", default)]
  pub state: String,
  #[serde(rename = "_aStats", default)]
  pub stats: FileserverStats,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct FileserverStats {
  #[serde(rename = "_a1hr", default)]
  pub hour: Option<FileserverStatsBucket>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FileserverStatsBucket {
  #[serde(rename = "_fRate", default)]
  pub rate: f64,
  #[serde(rename = "_nRequests", default)]
  pub requests: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateSnapshot {
  pub remote_updated_at: i64,
  pub files: Vec<SubmissionFile>,
}

impl UpdateSnapshot {
  pub fn parse_many(
    value: serde_json::Value,
    submissions: &[crate::providers::SubmissionRef],
  ) -> Vec<Option<Self>> {
    let values = match value {
      serde_json::Value::Array(values)
        if submissions.len() == 1 && values.first().is_some_and(serde_json::Value::is_string) =>
      {
        vec![serde_json::Value::Array(values)]
      }
      serde_json::Value::Array(values) => values,
      value => vec![value],
    };
    values
      .into_iter()
      .zip(submissions)
      .map(|(value, submission)| Self::parse(value, submission))
      .collect()
  }

  fn parse(value: serde_json::Value, submission: &crate::providers::SubmissionRef) -> Option<Self> {
    let fields = value.as_array()?;
    let profile_url = fields.first()?.as_str()?;
    let parsed_url = reqwest::Url::parse(profile_url).ok()?;
    if parsed_url.host_str() != Some("gamebanana.com")
      || parsed_url.path()
        != format!(
          "/{}/{}",
          submission.submission_type.gamebanana_path(),
          submission.submission_id
        )
    {
      return None;
    }
    let remote_updated_at = fields.get(1)?.as_i64()?;
    let files = parse_update_files(fields.get(2)?);
    Some(Self {
      remote_updated_at,
      files,
    })
  }
}

// Core returns files as an object keyed by file id, or an empty array when there are none.
fn parse_update_files(value: &serde_json::Value) -> Vec<SubmissionFile> {
  match value {
    serde_json::Value::Array(files) => parse_file_entries(files.clone()),
    serde_json::Value::Object(files) => parse_file_entries(files.values().cloned().collect()),
    _ => Vec::new(),
  }
}

/// `Core/Item/Data` reports request-level failures as an HTTP 200 error object.
pub fn core_error(value: &serde_json::Value) -> Option<String> {
  let fields = value.as_object()?;
  let code = fields.get("error_code").and_then(serde_json::Value::as_str);
  let message = fields.get("error").and_then(serde_json::Value::as_str);
  if code.is_none() && message.is_none() {
    return None;
  }
  Some(format!(
    "{}: {}",
    code.unwrap_or("UNKNOWN"),
    message.unwrap_or_default()
  ))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BulkHydration {
  pub name: String,
  pub download_count: u64,
  pub category: String,
  pub root_category: String,
  pub description: String,
  pub text: String,
  pub files_updated_at: Option<i64>,
}

impl BulkHydration {
  pub fn parse_many(value: serde_json::Value) -> Vec<Option<Self>> {
    match value {
      serde_json::Value::Array(records) => records.into_iter().map(Self::from_array).collect(),
      serde_json::Value::Object(fields) => vec![Self::from_object(&fields)],
      _ => Vec::new(),
    }
  }

  fn from_array(value: serde_json::Value) -> Option<Self> {
    let values = value.as_array()?;
    let (text, files) = match values.get(5..)? {
      [text, files] => (text.as_str().unwrap_or_default(), files),
      [files] if files.is_object() || files.is_array() => ("", files),
      _ => return None,
    };
    Some(Self {
      name: values.first()?.as_str()?.to_string(),
      download_count: values.get(1)?.as_u64()?,
      category: values.get(2)?.as_str().unwrap_or_default().to_string(),
      root_category: values.get(3)?.as_str().unwrap_or_default().to_string(),
      description: values.get(4)?.as_str().unwrap_or_default().to_string(),
      text: text.to_string(),
      files_updated_at: latest_file_date(files),
    })
  }

  fn from_object(fields: &serde_json::Map<String, serde_json::Value>) -> Option<Self> {
    Some(Self {
      name: fields.get("name")?.as_str()?.to_string(),
      download_count: fields.get("downloads")?.as_u64()?,
      category: string_field(fields, "Category().name"),
      root_category: string_field(fields, "RootCategory().name"),
      description: string_field(fields, "description"),
      text: string_field(fields, "text"),
      files_updated_at: fields.get("Files().aFiles()").and_then(latest_file_date),
    })
  }
}

fn latest_file_date(files: &serde_json::Value) -> Option<i64> {
  parse_update_files(files)
    .iter()
    .filter_map(|file| file.date_added)
    .max()
}

fn string_field(fields: &serde_json::Map<String, serde_json::Value>, key: &str) -> String {
  fields
    .get(key)
    .and_then(serde_json::Value::as_str)
    .unwrap_or_default()
    .to_string()
}

#[cfg(test)]
mod tests {
  use super::{
    BulkHydration, CollectionDescription, DownloadPage, FileserverPage, IndexPage, Profile,
    SubmissionFile, UpdateSnapshot, core_error,
  };
  use crate::providers::SubmissionRef;

  #[test]
  fn collection_index_keeps_public_collections() {
    let page: IndexPage = serde_json::from_str(
      r#"{
        "_aMetadata":{"_nRecordCount":3,"_nPerpage":50,"_bIsComplete":true},
        "_aRecords":[
          {"_idRow":164637,"_sModelName":"Collection","_sName":"Vanilla-ish Skins",
           "_sProfileUrl":"https://gamebanana.com/collections/164637","_nItemCount":222,
           "_bHasContentRatings":true,
           "_aSubmitter":{"_idRow":4099386,"_sName":"tamie128","_sAvatarUrl":"https://images.gamebanana.com/img/av/a.jpg"}},
          {"_idRow":2,"_sModelName":"Collection","_sName":"Hidden","_bIsPrivate":true},
          {"_idRow":3,"_sModelName":"Mod","_sName":"Not a collection"}
        ]
      }"#,
    )
    .unwrap();
    let collections = page.valid_collections();
    assert_eq!(collections.len(), 1);
    let collection = &collections[0];
    assert_eq!(collection.item_count, 222);
    assert_eq!(collection.likes, 0);
    assert!(collection.has_content_ratings);
    let submitter = collection.submitter.as_ref().unwrap();
    assert_eq!(submitter.name, "tamie128");
    assert_eq!(
      submitter.avatar_url.as_deref(),
      Some("https://images.gamebanana.com/img/av/a.jpg")
    );
  }

  #[test]
  fn collection_items_keep_order_and_skip_other_models() {
    let page: IndexPage = serde_json::from_str(
      r#"{
        "_aMetadata":{"_nRecordCount":4,"_nPerpage":15,"_bIsComplete":true},
        "_aRecords":[
          {"_idRow":30,"_sModelName":"Wip","_sName":"Work"},
          {"_idRow":10,"_sModelName":"Mod","_sName":"Skin"},
          {"_idRow":99,"_sModelName":"Tool","_sName":"Tool"},
          {"_idRow":20,"_sModelName":"Sound","_sName":"Voice"}
        ]
      }"#,
    )
    .unwrap();
    let slugs = page
      .collection_items()
      .iter()
      .map(|item| item.to_slug().unwrap())
      .collect::<Vec<_>>();
    assert_eq!(slugs, ["wip-30", "10", "snd-20"]);
  }

  #[test]
  fn collection_descriptions_parse_single_and_batched_responses() {
    let single = CollectionDescription::parse_many(serde_json::json!(["Short", "<b>Long</b>"]), 1);
    assert_eq!(
      single,
      vec![Some(CollectionDescription {
        description: "Short".to_string(),
        text: "<b>Long</b>".to_string(),
      })]
    );
    let batched = CollectionDescription::parse_many(
      serde_json::json!([["A", ""], {"error": "missing", "error_code": "INVALID_PARAMS"}]),
      2,
    );
    assert_eq!(batched.len(), 2);
    assert_eq!(batched[0].as_ref().unwrap().description, "A");
    assert!(batched[1].is_none());
  }

  #[test]
  fn malformed_index_records_do_not_discard_the_page() {
    let json = r#"{
      "_aMetadata":{"_nRecordCount":2,"_nPerpage":2,"_bIsComplete":true},
      "_aRecords":[
        {"_idRow":1,"_sModelName":"Mod","_sName":"Valid","_sProfileUrl":"https://gamebanana.com/mods/1"},
        {"_idRow":"broken","_sName":[]}
      ]
    }"#;

    let page: IndexPage = serde_json::from_str(json).unwrap();

    assert_eq!(page.valid_records().len(), 1);
    assert_eq!(page.metadata.record_count, 2);
  }

  #[test]
  fn index_preview_media_and_likes_are_parsed() {
    let page: IndexPage = serde_json::from_value(serde_json::json!({
      "_aRecords": [{
        "_idRow": 715800,
        "_sModelName": "Mod",
        "_sName": "Freezie Arctic Blast",
        "_sProfileUrl": "https://gamebanana.com/mods/715800",
        "_nLikeCount": 1,
        "_aPreviewMedia": {
          "_aImages": [
            {
              "_sBaseUrl": "https://images.gamebanana.com/img/ss/mods",
              "_sFile": "6aa29695c5905.jpg"
            },
            {
              "_sBaseUrl": "http://insecure.example/img",
              "_sFile": "ignored.jpg"
            }
          ]
        }
      }]
    }))
    .unwrap();
    let record = &page.valid_records()[0];
    assert_eq!(record.likes, 1);
    assert_eq!(
      record.preview_media.image_urls(),
      ["https://images.gamebanana.com/img/ss/mods/6aa29695c5905.jpg"]
    );
    assert_eq!(record.preview_media.thumbnail_url(), None);
  }

  #[test]
  fn thumbnail_comes_from_the_cover_image_rendition() {
    let media: super::PreviewMedia = serde_json::from_value(serde_json::json!({
      "_aImages": [
        {
          "_sBaseUrl": "https://images.gamebanana.com/img/ss/mods",
          "_sFile": "cover.jpg",
          "_sFile530": "530-90_cover.jpg"
        },
        {
          "_sBaseUrl": "https://images.gamebanana.com/img/ss/mods",
          "_sFile": "second.jpg",
          "_sFile530": "530-90_second.jpg"
        }
      ]
    }))
    .unwrap();
    assert_eq!(
      media.thumbnail_url().as_deref(),
      Some("https://images.gamebanana.com/img/ss/mods/530-90_cover.jpg")
    );
  }

  #[test]
  fn missing_index_metadata_preserves_valid_records() {
    let page: IndexPage = serde_json::from_value(serde_json::json!({
      "_aRecords": [{"_idRow": 1, "_sModelName": "Mod", "_sName": "Valid", "_sProfileUrl": "https://gamebanana.com/mods/1"}]
    }))
    .unwrap();
    assert_eq!(page.valid_records().len(), 1);
    assert_eq!(page.metadata.record_count, 0);
    assert!(!page.metadata.is_complete);
  }

  #[test]
  fn malformed_download_entries_preserve_valid_files() {
    let payload = serde_json::json!({"_idRow": 42, "_aFiles": [
      {"_idRow": 1, "_sFile": "valid.vpk"},
      {"_sFile": "missing-id.vpk"},
      {"_idRow": "invalid"},
      {"_idRow": 0},
      {"_idRow": 2, "_nFilesize": "invalid"},
      {"_idRow": 3, "_sFile": "another.vpk"}
    ]});
    let profile: Profile = serde_json::from_value(payload.clone()).unwrap();
    let download: DownloadPage = serde_json::from_value(payload).unwrap();
    for files in [profile.files, download.files] {
      assert_eq!(
        files.iter().map(|file| file.id).collect::<Vec<_>>(),
        vec![1, 3]
      );
    }
  }

  #[test]
  fn download_page_keeps_archived_files_separate() {
    let download: DownloadPage = serde_json::from_value(serde_json::json!({
      "_aFiles": [{"_idRow": 3, "_sFile": "current.zip"}],
      "_aArchivedFiles": [{"_idRow": 1, "_sFile": "old.zip"}]
    }))
    .unwrap();
    assert_eq!(
      download
        .files
        .iter()
        .map(|file| file.id)
        .collect::<Vec<_>>(),
      vec![3]
    );
    assert_eq!(
      download
        .archived_files
        .iter()
        .map(|file| file.id)
        .collect::<Vec<_>>(),
      vec![1]
    );
  }

  #[test]
  fn missing_index_records_are_not_an_empty_catalog() {
    let response = serde_json::json!({
      "_aMetadata": {"_bIsComplete": true}
    });

    assert!(serde_json::from_value::<IndexPage>(response).is_err());
  }

  #[test]
  fn bulk_hydration_accepts_multicall_and_single_item_shapes() {
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
      "../../../tests/fixtures/gamebanana/core-item-data.json"
    ))
    .unwrap();
    let multi = BulkHydration::parse_many(fixture["modMulticall"].clone());
    let single = BulkHydration::parse_many(fixture["sound"].clone());

    assert_eq!(multi.len(), 2);
    assert_eq!(multi[0].as_ref().unwrap().category, "Drifter");
    assert_eq!(
      multi[0].as_ref().unwrap().files_updated_at,
      Some(1787320784)
    );
    assert_eq!(multi[1].as_ref().unwrap().files_updated_at, None);
    assert_eq!(single.len(), 1);
    assert_eq!(single[0].as_ref().unwrap().category, "Abilities");
    assert_eq!(
      single[0].as_ref().unwrap().files_updated_at,
      Some(1791033883)
    );
  }

  #[test]
  fn core_errors_are_detected_instead_of_parsed_as_records() {
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
      "../../../tests/fixtures/gamebanana/core-item-data.json"
    ))
    .unwrap();

    assert_eq!(
      core_error(&fixture["invalidFields"]).as_deref(),
      Some("INVALID_FIELDS_PARAM: Unrecognized [fields] `bogusfield`")
    );
    assert_eq!(core_error(&fixture["modMulticall"]), None);
    assert_eq!(core_error(&fixture["sound"]), None);
  }

  #[test]
  fn fileserver_fixture_is_tolerantly_deserialized() {
    let page: FileserverPage = serde_json::from_str(include_str!(
      "../../../tests/fixtures/gamebanana/fileservers.json"
    ))
    .unwrap();

    assert!(!page.records.is_empty());
    assert!(page.records.iter().all(|server| !server.domain.is_empty()));
  }

  #[test]
  fn update_snapshots_verify_single_and_multicall_identity() {
    let mod_ref = SubmissionRef::parse_slug("123").unwrap();
    let sound_ref = SubmissionRef::parse_slug("snd-456").unwrap();
    let file = serde_json::json!({
      "_idRow": 9,
      "_sFile": "archive.zip",
      "_nFilesize": 8,
      "_sDownloadUrl": "https://gamebanana.com/dl/9",
      "_tsDateAdded": 200,
      "_sMd5Checksum": "a64a0e51930cb356581d3de2b3fa7a09"
    });
    let single = serde_json::json!(["https://gamebanana.com/mods/123", 300, [file.clone()]]);
    let multi = serde_json::json!([
      single.clone(),
      ["https://gamebanana.com/sounds/456", 301, [file]]
    ]);

    let parsed_single = UpdateSnapshot::parse_many(single, std::slice::from_ref(&mod_ref));
    assert_eq!(parsed_single.len(), 1);
    assert_eq!(parsed_single[0].as_ref().unwrap().files[0].id, 9);

    let parsed_multi = UpdateSnapshot::parse_many(multi, &[mod_ref, sound_ref]);
    assert!(parsed_multi.iter().all(Option::is_some));
  }

  #[test]
  fn treats_an_empty_md5_as_unknown() {
    let file = |md5: serde_json::Value| {
      serde_json::from_value::<SubmissionFile>(serde_json::json!({
        "_idRow": 9,
        "_sFile": "archive.zip",
        "_sMd5Checksum": md5
      }))
      .unwrap()
      .md5
    };
    assert_eq!(file(serde_json::json!("")), None);
    assert_eq!(file(serde_json::json!("  ")), None);
    assert_eq!(file(serde_json::Value::Null), None);
    assert_eq!(
      file(serde_json::json!("a64a0e51930cb356581d3de2b3fa7a09")).as_deref(),
      Some("a64a0e51930cb356581d3de2b3fa7a09")
    );
  }

  #[test]
  fn update_snapshots_reject_reordered_or_untrusted_identity() {
    let submissions = [
      SubmissionRef::parse_slug("123").unwrap(),
      SubmissionRef::parse_slug("snd-456").unwrap(),
    ];
    let response = serde_json::json!([
      ["https://gamebanana.com/sounds/456", 1, []],
      ["https://evil.test/mods/123", 1, []]
    ]);

    let parsed = UpdateSnapshot::parse_many(response, &submissions);
    assert_eq!(parsed.len(), 2);
    assert!(parsed.iter().all(Option::is_none));
  }
}
