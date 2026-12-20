use super::categories::{CatalogCategory, decode_category_path};
use super::schema::{submission, submission_fts};
use super::store::{
  Catalog, CatalogRecord, SubmissionRow, decode_images, decode_strings, provider_name,
  submission_type_name,
};
use crate::errors::Error;
use crate::providers::{SubmissionProvider, SubmissionRef, SubmissionType};
use diesel::OptionalExtension;
use diesel::dsl::sql;
use diesel::prelude::*;
use diesel::sql_types::{Bool, Double, Text};
use diesel::sqlite::Sqlite;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use ts_rs::TS;

const MAX_PAGE_SIZE: u32 = 5_000;
const MAX_AUTHOR_RESULTS: usize = 5;

#[derive(Debug, Clone, Copy, Default, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub enum CatalogSort {
  #[default]
  Default,
  LastUpdated,
  DownloadCount,
  Rating,
  ReleaseDate,
  /// Downloads per day since release, with two days added to every age so a
  /// mod's first hours don't dominate.
  Trending,
}

#[derive(Debug, Clone, Default, Deserialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase", default)]
pub struct CatalogQuery {
  pub search: String,
  pub categories: Vec<String>,
  pub category_keys: Vec<String>,
  pub heroes: Vec<String>,
  pub author_remote_id: Option<String>,
  pub exclude_filters: bool,
  pub is_audio: Option<bool>,
  pub is_map: Option<bool>,
  pub hide_nsfw: bool,
  pub nsfw_only: bool,
  pub hide_obsolete: bool,
  #[ts(type = "number | null")]
  pub updated_after: Option<i64>,
  #[ts(type = "number | null")]
  pub updated_before: Option<i64>,
  #[ts(type = "number | null")]
  pub added_after: Option<i64>,
  #[ts(type = "number | null")]
  pub added_before: Option<i64>,
  pub favorites: Vec<String>,
  pub include_wips: bool,
  /// Restricts results to one submission type. Selecting `Wip` returns WIPs
  /// regardless of `include_wips`.
  pub submission_type: Option<SubmissionType>,
  #[ts(skip)]
  pub excluded_slugs: Vec<String>,
  /// Slugs a policy correction marks as maps, overriding the stored `is_map` filter.
  #[ts(skip)]
  pub corrected_map_slugs: Vec<String>,
  /// Slugs a policy correction marks as not maps, such as base-map replacements
  /// uploaded to the Maps category.
  #[ts(skip)]
  pub corrected_non_map_slugs: Vec<String>,
  pub sort: CatalogSort,
  pub page: u32,
  pub page_size: u32,
}

/// One distinct category path/hero pairing within a browse scope, so filter menus
/// can list their options without the whole result set being loaded.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct CatalogFacet {
  pub category: String,
  pub hero: Option<String>,
  pub category_path: Vec<CatalogCategory>,
}

/// A submitter whose name matches a search, totalled over their submissions in
/// the browse scope.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, rename_all = "camelCase")]
#[serde(rename_all = "camelCase")]
pub struct CatalogAuthor {
  pub author_remote_id: String,
  pub name: String,
  pub submission_count: u32,
  #[ts(type = "number")]
  pub download_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPage {
  pub items: Vec<CatalogRecord>,
  pub total: u64,
  pub page: u32,
  pub page_size: u32,
}

impl Catalog {
  pub async fn query(&self, query: CatalogQuery) -> Result<CatalogPage, Error> {
    let page_size = query.page_size.clamp(1, MAX_PAGE_SIZE);
    let page = query.page;
    self
      .pool
      .run(move |connection| {
        let search = fts_query(&query.search);
        let count = filtered_query(&query, search.as_deref())
          .count()
          .get_result::<i64>(connection)?;
        let total = u64::try_from(count)
          .map_err(|_| Error::Catalog("catalog count was negative".to_string()))?;
        let limit = i64::from(page_size);
        let offset = i64::from(page.saturating_mul(page_size));
        let rows = match (query.sort, search.as_deref()) {
          (CatalogSort::Default, Some(search)) => {
            load_ranked_search(connection, &query, search, limit, offset)?
          }
          (sort, search) => ordered_query(filtered_query(&query, search), sort)
            .limit(limit)
            .offset(offset)
            .load::<SubmissionRow>(connection)?,
        };
        let items = rows
          .into_iter()
          .map(CatalogRecord::try_from)
          .collect::<Result<Vec<_>, _>>()?;
        Ok(CatalogPage {
          items,
          total,
          page,
          page_size,
        })
      })
      .await
  }

  /// Facets for the query's scope (submission type, audio/map flags, author and
  /// policy exclusions). Search and the user's other filters are ignored so
  /// selecting one option never hides the rest.
  pub async fn facets(&self, query: CatalogQuery) -> Result<Vec<CatalogFacet>, Error> {
    let scope = CatalogQuery {
      author_remote_id: query.author_remote_id,
      is_audio: query.is_audio,
      is_map: query.is_map,
      include_wips: query.include_wips,
      submission_type: query.submission_type,
      excluded_slugs: query.excluded_slugs,
      corrected_map_slugs: query.corrected_map_slugs,
      corrected_non_map_slugs: query.corrected_non_map_slugs,
      ..CatalogQuery::default()
    };
    self
      .pool
      .run(move |connection| {
        let rows = filtered_query(&scope, None)
          .select((
            submission::category,
            submission::hero,
            submission::category_path,
          ))
          .distinct()
          .order_by((
            submission::category.asc(),
            submission::hero.asc(),
            submission::category_path.asc(),
          ))
          .load::<(String, Option<String>, String)>(connection)?;
        rows
          .into_iter()
          .map(|(category, hero, category_path)| {
            Ok(CatalogFacet {
              category,
              hero,
              category_path: decode_category_path(&category_path)?,
            })
          })
          .collect()
      })
      .await
  }

  /// Authors whose name matches the search, most downloaded first. Like facets,
  /// only the query's scope applies, plus the NSFW toggle so a hidden mod
  /// cannot surface its author.
  pub async fn authors(&self, query: CatalogQuery) -> Result<Vec<CatalogAuthor>, Error> {
    let Some(search) = fts_query(&query.search).map(|terms| format!("author : ({terms})")) else {
      return Ok(Vec::new());
    };
    let scope = CatalogQuery {
      is_audio: query.is_audio,
      is_map: query.is_map,
      hide_nsfw: query.hide_nsfw,
      include_wips: query.include_wips,
      submission_type: query.submission_type,
      excluded_slugs: query.excluded_slugs,
      corrected_map_slugs: query.corrected_map_slugs,
      corrected_non_map_slugs: query.corrected_non_map_slugs,
      ..CatalogQuery::default()
    };
    self
      .pool
      .run(move |connection| {
        // Match on any name, then total every submission of those authors, so
        // a rename does not drop the submissions stored under the old name.
        let matching = filtered_query(&scope, Some(&search)).select(submission::author_remote_id);
        let rows = filtered_query(&scope, None)
          .filter(submission::author_remote_id.eq_any(matching))
          .select((
            submission::author_remote_id.assume_not_null(),
            submission::author,
            submission::download_count,
            submission::remote_updated_at,
          ))
          .load::<(String, String, i64, i64)>(connection)?;
        Ok(rank_authors(rows))
      })
      .await
  }

  pub async fn get(&self, submission: SubmissionRef) -> Result<Option<CatalogRecord>, Error> {
    self
      .pool
      .run(move |connection| {
        let row = submission::table
          .find((
            provider_name(submission.provider),
            submission_type_name(submission.submission_type),
            submission.submission_id,
          ))
          .filter(submission::is_tombstoned.eq(false))
          .select(SubmissionRow::as_select())
          .first::<SubmissionRow>(connection)
          .optional()
          .map_err(Error::from)?;
        row.map(CatalogRecord::try_from).transpose()
      })
      .await
  }
}

fn filtered_query<'a>(
  query: &'a CatalogQuery,
  search: Option<&'a str>,
) -> submission::BoxedQuery<'a, Sqlite> {
  let mut statement = submission::table
    .filter(submission::is_tombstoned.eq(false))
    .into_boxed();
  match query.submission_type {
    Some(submission_type) => {
      statement =
        statement.filter(submission::submission_type.eq(submission_type_name(submission_type)));
    }
    None if !query.include_wips => {
      statement =
        statement.filter(submission::submission_type.ne(submission_type_name(SubmissionType::Wip)));
    }
    None => {}
  }
  // The FTS table is not keyed by rowid, so a subquery correlated on the
  // submission key reruns the MATCH for every catalog row (seconds per search).
  // Keeping the MATCH uncorrelated evaluates it once.
  if let Some(search) = search {
    statement = statement.filter(
      sql::<Bool>(
        "(submission.provider, submission.submission_type, submission.submission_id) IN (
           SELECT provider, submission_type, submission_id FROM submission_fts
           WHERE submission_fts MATCH ",
      )
      .bind::<Text, _>(search)
      .sql(")"),
    );
  }
  if let Some(author_remote_id) = &query.author_remote_id {
    statement = statement.filter(submission::author_remote_id.eq(author_remote_id));
  }
  statement = filter_categories(
    statement,
    &query.categories,
    &query.category_keys,
    query.exclude_filters,
  );
  statement = filter_heroes(statement, &query.heroes, query.exclude_filters);
  if let Some(is_audio) = query.is_audio {
    statement = statement.filter(submission::is_audio.eq(is_audio));
  }
  if let Some(is_map) = query.is_map {
    let (joining, leaving) = if is_map {
      (&query.corrected_map_slugs, &query.corrected_non_map_slugs)
    } else {
      (&query.corrected_non_map_slugs, &query.corrected_map_slugs)
    };
    statement = statement.filter(
      submission::is_map
        .eq(is_map)
        .and(submission::slug.ne_all(leaving))
        .or(submission::slug.eq_any(joining)),
    );
  }
  if query.hide_nsfw {
    statement = statement.filter(submission::is_nsfw.eq(false));
  }
  if query.nsfw_only {
    statement = statement.filter(submission::is_nsfw.eq(true));
  }
  if query.hide_obsolete {
    statement = statement.filter(submission::is_obsolete.eq(false));
  }
  if let Some(updated_after) = query.updated_after {
    statement = statement.filter(submission::remote_updated_at.ge(updated_after));
  }
  if let Some(updated_before) = query.updated_before {
    statement = statement.filter(submission::remote_updated_at.lt(updated_before));
  }
  if let Some(added_after) = query.added_after {
    statement = statement.filter(submission::remote_added_at.ge(added_after));
  }
  if let Some(added_before) = query.added_before {
    statement = statement.filter(submission::remote_added_at.lt(added_before));
  }
  if !query.excluded_slugs.is_empty() {
    statement = statement.filter(submission::slug.ne_all(&query.excluded_slugs));
  }
  if !query.favorites.is_empty() {
    statement = statement.filter(submission::slug.eq_any(&query.favorites));
  }
  statement
}

fn filter_heroes<'a>(
  mut statement: submission::BoxedQuery<'a, Sqlite>,
  heroes: &'a [String],
  exclude: bool,
) -> submission::BoxedQuery<'a, Sqlite> {
  if heroes.is_empty() {
    return statement;
  }
  let includes_none = heroes.iter().any(|hero| hero == "None");
  let named = heroes
    .iter()
    .filter(|hero| hero.as_str() != "None")
    .collect::<Vec<_>>();
  statement = match (exclude, includes_none, named.is_empty()) {
    (false, true, false) => statement.filter(
      submission::hero
        .eq_any(named)
        .or(submission::hero.is_null()),
    ),
    (false, true, true) => statement.filter(submission::hero.is_null()),
    (false, false, false) => statement.filter(submission::hero.eq_any(named)),
    (true, true, false) => statement.filter(
      submission::hero
        .ne_all(named)
        .and(submission::hero.is_not_null()),
    ),
    (true, true, true) => statement.filter(submission::hero.is_not_null()),
    (true, false, false) => statement.filter(
      submission::hero
        .ne_all(named)
        .or(submission::hero.is_null()),
    ),
    (_, _, true) => statement,
  };
  statement
}

/// Groups `(author id, name, downloads, updated at)` rows by author. The name
/// comes from the latest update, since members can rename themselves.
fn rank_authors(rows: Vec<(String, String, i64, i64)>) -> Vec<CatalogAuthor> {
  let mut authors: HashMap<String, (CatalogAuthor, i64)> = HashMap::new();
  for (author_remote_id, name, downloads, updated_at) in rows {
    let (author, latest_update) = authors.entry(author_remote_id.clone()).or_insert_with(|| {
      (
        CatalogAuthor {
          author_remote_id,
          name: name.clone(),
          submission_count: 0,
          download_count: 0,
        },
        updated_at,
      )
    });
    author.submission_count += 1;
    author.download_count += u64::try_from(downloads).unwrap_or(0);
    if updated_at > *latest_update {
      author.name = name;
      *latest_update = updated_at;
    }
  }
  let mut ranked = authors
    .into_values()
    .map(|(author, _)| author)
    .collect::<Vec<_>>();
  ranked.sort_by(|left, right| {
    right
      .download_count
      .cmp(&left.download_count)
      .then_with(|| left.name.cmp(&right.name))
  });
  ranked.truncate(MAX_AUTHOR_RESULTS);
  ranked
}

fn fts_query(search: &str) -> Option<String> {
  let terms = search
    .split_whitespace()
    .map(|term| term.replace('"', "\"\""))
    .filter(|term| !term.is_empty())
    .map(|term| format!("\"{term}\"*"))
    .collect::<Vec<_>>();
  (!terms.is_empty()).then(|| terms.join(" AND "))
}

fn ordered_query(
  statement: submission::BoxedQuery<'_, Sqlite>,
  sort: CatalogSort,
) -> submission::BoxedQuery<'_, Sqlite> {
  match sort {
    CatalogSort::Default | CatalogSort::DownloadCount => {
      statement.order_by((submission::download_count.desc(), submission::slug.asc()))
    }
    CatalogSort::LastUpdated => {
      statement.order_by((submission::remote_updated_at.desc(), submission::slug.asc()))
    }
    CatalogSort::Rating => statement.order_by((submission::likes.desc(), submission::slug.asc())),
    CatalogSort::ReleaseDate => {
      statement.order_by((submission::remote_added_at.desc(), submission::slug.asc()))
    }
    CatalogSort::Trending => statement.order_by((
      sql::<Double>(
        "submission.download_count / (MAX(0, CAST(strftime('%s', 'now') AS INTEGER) - submission.remote_added_at) / 86400.0 + 2)",
      )
      .desc(),
      submission::slug.asc(),
    )),
  }
}

/// Relevance-ordered search. Driving the join from the FTS MATCH computes each
/// row's bm25 score once; the browse filters apply through an uncorrelated slug
/// subquery so they stay shared with `filtered_query`.
fn load_ranked_search(
  connection: &mut SqliteConnection,
  query: &CatalogQuery,
  search: &str,
  limit: i64,
  offset: i64,
) -> QueryResult<Vec<SubmissionRow>> {
  submission::table
    .inner_join(
      submission_fts::table.on(
        submission_fts::provider
          .eq(submission::provider)
          .and(submission_fts::submission_type.eq(submission::submission_type))
          .and(submission_fts::submission_id.eq(submission::submission_id)),
      ),
    )
    .filter(sql::<Bool>("submission_fts MATCH ").bind::<Text, _>(search))
    .filter(submission::slug.eq_any(filtered_query(query, None).select(submission::slug)))
    .order_by((
      sql::<Double>("bm25(submission_fts)").asc(),
      submission::slug.asc(),
    ))
    .select(SubmissionRow::as_select())
    .limit(limit)
    .offset(offset)
    .load(connection)
}

fn filter_categories<'a>(
  statement: submission::BoxedQuery<'a, Sqlite>,
  categories: &'a [String],
  category_keys: &'a [String],
  exclude: bool,
) -> submission::BoxedQuery<'a, Sqlite> {
  const PREDEFINED: &[&str] = &[
    "Maps",
    "Skins",
    "Gameplay Modifications",
    "HUD",
    "Model Replacement",
    "Music",
    "Abilities",
    "Weapons",
    "VOs",
    "Killsounds",
    "Killstreak Music",
  ];
  if categories.is_empty() && category_keys.is_empty() {
    return statement;
  }
  let includes_other = categories.iter().any(|category| category == "Other/Misc");
  let named = categories
    .iter()
    .filter(|category| category.as_str() != "Other/Misc")
    .collect::<Vec<_>>();
  let mut matches: Box<dyn BoxableExpression<submission::table, Sqlite, SqlType = Bool> + 'a> =
    Box::new(submission::category.eq_any(named));
  if includes_other {
    matches = Box::new(matches.or(submission::category.ne_all(PREDEFINED)));
  }
  // Every ancestor is stored in the path, so selecting a parent matches its
  // descendants without loading them before counting and pagination.
  for key in category_keys {
    matches = Box::new(
      matches.or(
        sql::<Bool>(
          "EXISTS (SELECT 1 FROM json_each(submission.category_path) AS catalog_category
         WHERE json_extract(catalog_category.value, '$.key') = ",
        )
        .bind::<Text, _>(key)
        .sql(")"),
      ),
    );
  }
  if exclude {
    statement.filter(diesel::dsl::not(matches))
  } else {
    statement.filter(matches)
  }
}

impl TryFrom<SubmissionRow> for CatalogRecord {
  type Error = Error;

  fn try_from(row: SubmissionRow) -> Result<Self, Self::Error> {
    let provider = match row.provider.as_str() {
      "gamebanana" => SubmissionProvider::Gamebanana,
      "local" => SubmissionProvider::Local,
      value => return Err(Error::Catalog(format!("unknown catalog provider: {value}"))),
    };
    let submission_type = match row.submission_type.as_str() {
      "mod" => SubmissionType::Mod,
      "sound" => SubmissionType::Sound,
      "wip" => SubmissionType::Wip,
      value => return Err(Error::Catalog(format!("unknown submission type: {value}"))),
    };
    Ok(Self {
      submission: SubmissionRef {
        provider,
        submission_type,
        submission_id: row.submission_id,
      },
      name: row.name,
      author: row.author,
      author_remote_id: row.author_remote_id,
      description: row.description,
      profile_url: row.profile_url,
      category: row.category,
      category_path: decode_category_path(&row.category_path)?,
      // A rollback may encounter video providers written by a newer version.
      videos: row
        .videos
        .and_then(|videos| serde_json::from_str(&videos).ok()),
      hero: row.hero,
      is_audio: row.is_audio,
      is_map: row.is_map,
      is_nsfw: row.is_nsfw,
      is_obsolete: row.is_obsolete,
      is_tombstoned: row.is_tombstoned,
      is_hydrated: row.is_hydrated,
      has_files: row.has_files,
      download_count: u64::try_from(row.download_count)
        .map_err(|_| Error::Catalog("catalog download count was negative".to_string()))?,
      likes: u64::try_from(row.likes)
        .map_err(|_| Error::Catalog("catalog like count was negative".to_string()))?,
      images: decode_images(&row.images)?,
      remote_added_at: row.remote_added_at,
      remote_updated_at: row.remote_updated_at,
      files_updated_at: row.files_updated_at,
      last_seen_snapshot: row.last_seen_snapshot,
      audio_url: row.audio_url,
      tags: decode_strings(&row.tags)?,
      development_state: row.development_state,
      completion_percentage: row
        .completion_percentage
        .map(u8::try_from)
        .transpose()
        .map_err(|_| Error::Catalog("catalog completion percentage out of range".to_string()))?,
      thumbnail_url: row.thumbnail_url.filter(|url| url.starts_with("https://")),
    })
  }
}

#[cfg(test)]
mod tests {
  use super::{CatalogAuthor, CatalogQuery, CatalogSort};
  use crate::providers::gamebanana::catalog::{
    Catalog, CatalogCategory, CatalogFacet, CatalogRecord,
  };
  use crate::providers::{SubmissionRef, SubmissionType};
  use tempfile::tempdir;

  fn record(slug: &str, name: &str, category: &str, hero: Option<&str>) -> CatalogRecord {
    CatalogRecord {
      submission: SubmissionRef::parse_slug(slug).unwrap(),
      name: name.to_string(),
      author: "Author".to_string(),
      author_remote_id: Some("42".to_string()),
      description: "searchable description".to_string(),
      profile_url: format!("https://gamebanana.com/mods/{slug}"),
      category: category.to_string(),
      category_path: Vec::new(),
      hero: hero.map(str::to_string),
      is_audio: slug.starts_with("snd-"),
      is_map: category == "Maps",
      is_nsfw: false,
      is_obsolete: false,
      is_tombstoned: false,
      is_hydrated: true,
      has_files: true,
      download_count: slug.len() as u64,
      likes: 1,
      images: Vec::new(),
      thumbnail_url: None,
      remote_added_at: 10,
      remote_updated_at: 20,
      files_updated_at: 0,
      last_seen_snapshot: None,
      audio_url: None,
      tags: Vec::new(),
      development_state: None,
      completion_percentage: None,
      videos: None,
    }
  }

  fn categorized(slug: &str, category: &str, path: &[(&str, &str)]) -> CatalogRecord {
    CatalogRecord {
      category_path: path
        .iter()
        .map(|(key, name)| CatalogCategory {
          key: (*key).to_string(),
          name: (*name).to_string(),
        })
        .collect(),
      ..record(slug, slug, category, None)
    }
  }

  #[tokio::test]
  async fn unreadable_video_cache_does_not_block_catalog_browsing() {
    use diesel::RunQueryDsl;
    use diesel::sql_types::Text;

    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("1", "Cached video", "Skins", None),
        record("2", "Other mod", "Skins", None),
      ])
      .await
      .unwrap();

    for payload in [
      "broken JSON",
      r#"[{"provider":"future-provider","id":"123"}]"#,
    ] {
      catalog
        .pool
        .run(move |connection| {
          diesel::sql_query("UPDATE submission SET videos = ? WHERE slug = '1'")
            .bind::<Text, _>(payload)
            .execute(connection)?;
          Ok(())
        })
        .await
        .unwrap();
      let page = catalog
        .query(CatalogQuery {
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      assert_eq!(page.total, 2);
      assert_eq!(page.items.len(), 2);
      assert!(page.items.iter().all(|item| item.videos.is_none()));
    }
  }

  const WALKER_PATH: &[(&str, &str)] = &[
    ("mod:33154", "Model Replacement"),
    ("mod:44691", "NPCs"),
    ("mod:44458", "Walker"),
  ];

  #[tokio::test]
  async fn ancestor_and_leaf_filters_apply_before_counting_and_pagination() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let guardian_path = [
      ("mod:33154", "Model Replacement"),
      ("mod:44691", "NPCs"),
      ("mod:44459", "Guardian"),
    ];
    catalog
      .upsert_records(vec![
        categorized("10", "Model Replacement", WALKER_PATH),
        categorized("11", "Model Replacement", &guardian_path),
        categorized(
          "12",
          "Model Replacement",
          &[("mod:33154", "Model Replacement"), ("mod:44460", "Urn")],
        ),
        record("13", "Unclassified world mod", "Model Replacement", None),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        category_keys: vec!["mod:44691".to_string()],
        page: 1,
        page_size: 1,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(page.total, 2);
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "11");
    assert_eq!(page.items[0].category_path.last().unwrap().name, "Guardian");

    let leaf = catalog
      .query(CatalogQuery {
        category_keys: vec!["mod:44458".to_string()],
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(leaf.total, 1);
    assert_eq!(leaf.items[0].submission.to_slug().unwrap(), "10");

    let broad = catalog
      .query(CatalogQuery {
        categories: vec!["Model Replacement".to_string()],
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(broad.total, 4);
  }

  #[tokio::test]
  async fn broad_and_hierarchical_categories_form_a_union_in_both_modes() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        categorized("10", "Model Replacement", WALKER_PATH),
        record("11", "Hero", "Skins", Some("Abrams")),
        record("12", "Unclassified world mod", "Model Replacement", None),
        record("13", "Unlisted root", "Unlisted root", None),
      ])
      .await
      .unwrap();

    for exclude in [false, true] {
      let page = catalog
        .query(CatalogQuery {
          categories: vec!["Skins".to_string()],
          category_keys: vec!["mod:44458".to_string(), "mod:44691".to_string()],
          exclude_filters: exclude,
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      let slugs = page
        .items
        .iter()
        .map(|record| record.submission.to_slug().unwrap())
        .collect::<Vec<_>>();
      assert_eq!(page.total, 2);
      assert_eq!(slugs, if exclude { ["12", "13"] } else { ["10", "11"] });

      let other = catalog
        .query(CatalogQuery {
          categories: vec!["Other/Misc".to_string()],
          category_keys: vec!["mod:44458".to_string()],
          exclude_filters: exclude,
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      let slugs = other
        .items
        .iter()
        .map(|record| record.submission.to_slug().unwrap())
        .collect::<Vec<_>>();
      assert_eq!(slugs, if exclude { ["11", "12"] } else { ["10", "13"] });
    }
  }

  #[tokio::test]
  async fn category_keys_are_bound_and_scoped_by_submission_type() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let escaped_key = "mod:44458' OR 1=1 -- \"\\";
    catalog
      .upsert_records(vec![
        categorized("10", "Model Replacement", WALKER_PATH),
        categorized("snd-10", "VOs", &[("sound:44458", "Walker")]),
        categorized("wip-10", "Model Replacement", &[("wip:44458", "Walker")]),
        categorized("11", "Model Replacement", &[(escaped_key, "Escaped")]),
      ])
      .await
      .unwrap();

    for (key, slug) in [
      ("mod:44458", "10"),
      ("sound:44458", "snd-10"),
      ("wip:44458", "wip-10"),
      (escaped_key, "11"),
    ] {
      let page = catalog
        .query(CatalogQuery {
          category_keys: vec![key.to_string()],
          include_wips: true,
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      assert_eq!(page.total, 1, "{key}");
      assert_eq!(page.items[0].submission.to_slug().unwrap(), slug);
    }
    let wrong_scope = catalog
      .query(CatalogQuery {
        category_keys: vec!["mod:44458".to_string()],
        submission_type: Some(SubmissionType::Sound),
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(wrong_scope.total, 0);
  }

  #[tokio::test]
  async fn non_world_category_ancestors_and_broad_unions_work_for_every_submission_type() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    for (submission_type, prefix, slug_prefix, root) in [
      (SubmissionType::Mod, "mod", "", "HUD"),
      (SubmissionType::Sound, "sound", "snd-", "VOs"),
      (SubmissionType::Wip, "wip", "wip-", "Skins"),
    ] {
      let root_key = format!("{prefix}:100");
      let parent_key = format!("{prefix}:200");
      let first_key = format!("{prefix}:300");
      let second_key = format!("{prefix}:301");
      catalog
        .upsert_records(vec![
          categorized(
            &format!("{slug_prefix}10"),
            root,
            &[
              (&root_key, root),
              (&parent_key, "Nested parent"),
              (&first_key, "First leaf"),
            ],
          ),
          categorized(
            &format!("{slug_prefix}11"),
            root,
            &[
              (&root_key, root),
              (&parent_key, "Nested parent"),
              (&second_key, "Second leaf"),
            ],
          ),
          record(&format!("{slug_prefix}12"), "Map", "Maps", None),
          record(&format!("{slug_prefix}13"), "Music", "Music", None),
        ])
        .await
        .unwrap();
      let scoped = CatalogQuery {
        submission_type: Some(submission_type),
        page_size: 10,
        ..CatalogQuery::default()
      };
      let page = catalog
        .query(CatalogQuery {
          category_keys: vec![parent_key.clone()],
          page: 1,
          page_size: 1,
          ..scoped.clone()
        })
        .await
        .unwrap();
      assert_eq!(page.total, 2, "{prefix}");
      assert_eq!(
        page.items[0].submission.to_slug().unwrap(),
        format!("{slug_prefix}11")
      );

      for exclude_filters in [false, true] {
        let page = catalog
          .query(CatalogQuery {
            categories: vec!["Maps".to_string()],
            category_keys: vec![parent_key.clone()],
            exclude_filters,
            ..scoped.clone()
          })
          .await
          .unwrap();
        assert_eq!(page.total, if exclude_filters { 1 } else { 3 }, "{prefix}");
        assert!(
          page
            .items
            .iter()
            .all(|entry| entry.submission.submission_type == submission_type)
        );
        assert_eq!(
          page.items.iter().any(|entry| entry.category == "Music"),
          exclude_filters
        );
      }
      let wrong_key = if prefix == "mod" {
        "sound:200"
      } else {
        "mod:200"
      };
      let wrong_scope = catalog
        .query(CatalogQuery {
          category_keys: vec![wrong_key.to_string()],
          ..scoped.clone()
        })
        .await
        .unwrap();
      assert_eq!(wrong_scope.total, 0, "{prefix}");
      let facets = catalog.facets(scoped).await.unwrap();
      assert_eq!(facets.len(), 4);
      assert!(
        facets
          .iter()
          .flat_map(|facet| &facet.category_path)
          .all(|entry| entry.key.starts_with(&format!("{prefix}:")))
      );
    }
  }

  #[tokio::test]
  async fn ranked_search_keeps_category_and_hero_filters() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut walker = categorized("10", "Model Replacement", WALKER_PATH);
    walker.name = "Amber Walker".to_string();
    let mut hero = walker.clone();
    hero.submission = SubmissionRef::parse_slug("11").unwrap();
    hero.hero = Some("Abrams".to_string());
    catalog
      .upsert_records(vec![
        walker,
        hero,
        record("12", "Amber skin", "Skins", None),
      ])
      .await
      .unwrap();
    let page = catalog
      .query(CatalogQuery {
        search: "Amber".to_string(),
        category_keys: vec!["mod:44691".to_string()],
        heroes: vec!["None".to_string()],
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "10");
  }

  #[tokio::test]
  async fn facets_preserve_distinct_paths_and_ignore_selected_category_keys() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        categorized("10", "Model Replacement", WALKER_PATH),
        categorized("11", "Model Replacement", WALKER_PATH),
        record("12", "Unclassified", "Model Replacement", None),
        categorized("snd-10", "VOs", &[("sound:44458", "Walker")]),
      ])
      .await
      .unwrap();
    let facets = catalog
      .facets(CatalogQuery {
        category_keys: vec!["mod:44458".to_string()],
        submission_type: Some(SubmissionType::Mod),
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(facets.len(), 2);
    assert!(facets.iter().any(|facet| facet.category_path.is_empty()));
    let walker = facets
      .iter()
      .find(|facet| !facet.category_path.is_empty())
      .unwrap();
    assert_eq!(walker.category, "Model Replacement");
    assert_eq!(walker.category_path.len(), 3);
    assert_eq!(walker.category_path.last().unwrap().key, "mod:44458");
  }

  #[tokio::test]
  async fn search_filter_sort_and_pagination_are_applied_in_sql() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("10", "Amber Skin", "Skins", Some("Abrams")),
        record("11", "Blue Skin", "Skins", None),
        record("snd-10", "Amber Voice", "VOs", None),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        search: "Amber".to_string(),
        categories: vec!["Skins".to_string()],
        sort: CatalogSort::DownloadCount,
        page_size: 1,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "10");
  }

  #[tokio::test]
  async fn default_sort_orders_search_results_by_relevance() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record(
          "20",
          "Amber with many other words in the name",
          "Skins",
          None,
        ),
        record("21", "Amber Amber Amber", "Skins", None),
        record("22", "Blue Skin", "Skins", None),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        search: "amb".to_string(),
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    let slugs = page
      .items
      .iter()
      .map(|item| item.submission.to_slug().unwrap())
      .collect::<Vec<_>>();
    assert_eq!(page.total, 2);
    assert_eq!(slugs, ["21", "20"]);
  }

  #[tokio::test]
  async fn facets_cover_the_scope_regardless_of_other_filters() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("30", "Amber Skin", "Skins", Some("Abrams")),
        record("31", "Blue Skin", "Skins", Some("Abrams")),
        record("32", "Menu Theme", "HUD", None),
        record("snd-30", "Amber Voice", "VOs", None),
      ])
      .await
      .unwrap();

    let facets = catalog
      .facets(CatalogQuery {
        search: "Amber".to_string(),
        categories: vec!["Skins".to_string()],
        submission_type: Some(SubmissionType::Mod),
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(
      facets,
      [
        CatalogFacet {
          category: "HUD".to_string(),
          hero: None,
          category_path: Vec::new(),
        },
        CatalogFacet {
          category: "Skins".to_string(),
          hero: Some("Abrams".to_string()),
          category_path: Vec::new(),
        },
      ]
    );
  }

  #[tokio::test]
  async fn added_range_filters_on_remote_added_at() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let added_at = |slug: &str, remote_added_at: i64| CatalogRecord {
      remote_added_at,
      ..record(slug, slug, "Skins", None)
    };
    catalog
      .upsert_records(vec![
        added_at("10", 100),
        added_at("11", 200),
        added_at("12", 300),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        added_after: Some(200),
        added_before: Some(300),
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "11");
  }

  #[tokio::test]
  async fn trending_sort_ranks_by_downloads_per_day_since_release() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let now = i64::try_from(
      std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs(),
    )
    .unwrap();
    let released = |slug: &str, days_ago: i64, download_count: u64| CatalogRecord {
      remote_added_at: now - days_ago * 86_400,
      download_count,
      ..record(slug, slug, "Skins", None)
    };
    catalog
      .upsert_records(vec![
        released("10", 28, 2_000),
        released("11", 400, 30_000),
        released("12", 2, 400),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        sort: CatalogSort::Trending,
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    let slugs: Vec<_> = page
      .items
      .iter()
      .map(|item| item.submission.to_slug().unwrap())
      .collect();
    assert_eq!(slugs, ["12", "11", "10"]);
  }

  #[tokio::test]
  async fn nsfw_only_returns_only_nsfw_submissions() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut nsfw = record("11", "Spicy", "Skins", None);
    nsfw.is_nsfw = true;
    catalog
      .upsert_records(vec![record("10", "Safe", "Skins", None), nsfw])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        nsfw_only: true,
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "11");
  }

  #[tokio::test]
  async fn wips_are_only_returned_when_requested() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut wip = record("wip-10", "Work in progress", "Audio", None);
    wip.development_state = Some("In Development".to_string());
    wip.completion_percentage = Some(40);
    catalog
      .upsert_records(vec![record("10", "Released", "Skins", None), wip])
      .await
      .unwrap();

    let default_page = catalog.query(CatalogQuery::default()).await.unwrap();
    assert_eq!(default_page.total, 1);
    assert_eq!(default_page.items[0].submission.to_slug().unwrap(), "10");

    let with_wips = catalog
      .query(CatalogQuery {
        include_wips: true,
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert_eq!(with_wips.total, 2);
    let stored = with_wips
      .items
      .iter()
      .find(|item| item.submission.to_slug().unwrap() == "wip-10")
      .unwrap();
    assert_eq!(stored.development_state.as_deref(), Some("In Development"));
    assert_eq!(stored.completion_percentage, Some(40));
  }

  #[tokio::test]
  async fn submission_type_restricts_results_to_one_type() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("10", "Mod", "Skins", None),
        record("snd-10", "Sound", "VOs", None),
        record("wip-10", "Wip", "Skins", None),
      ])
      .await
      .unwrap();

    for (submission_type, slug) in [
      (SubmissionType::Mod, "10"),
      (SubmissionType::Sound, "snd-10"),
      (SubmissionType::Wip, "wip-10"),
    ] {
      let page = catalog
        .query(CatalogQuery {
          submission_type: Some(submission_type),
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      assert_eq!(page.total, 1, "{submission_type:?}");
      assert_eq!(page.items[0].submission.to_slug().unwrap(), slug);
    }
  }

  #[tokio::test]
  async fn mod_and_sound_details_resolve_by_full_identity() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("10", "Mod", "Skins", None),
        record("snd-10", "Sound", "VOs", None),
      ])
      .await
      .unwrap();

    let sound = catalog
      .get(SubmissionRef::parse_slug("snd-10").unwrap())
      .await
      .unwrap()
      .unwrap();
    assert_eq!(sound.name, "Sound");
    assert_eq!(sound.author_remote_id.as_deref(), Some("42"));
  }

  #[tokio::test]
  async fn author_filter_matches_the_provider_member_id() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut other_author = record("11", "Other Author", "Skins", None);
    other_author.author_remote_id = Some("99".to_string());
    catalog
      .upsert_records(vec![
        record("10", "Matching Mod", "Skins", None),
        other_author,
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        author_remote_id: Some("42".to_string()),
        page_size: 10,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(page.total, 1);
    assert_eq!(page.items[0].name, "Matching Mod");
  }

  #[tokio::test]
  async fn policy_exclusions_are_applied_before_counting_and_pagination() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("10", "Allowed", "Skins", None),
        record("snd-10", "Hidden", "VOs", None),
      ])
      .await
      .unwrap();

    let page = catalog
      .query(CatalogQuery {
        excluded_slugs: vec!["snd-10".to_string()],
        page_size: 1,
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(page.total, 1);
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].submission.to_slug().unwrap(), "10");
  }

  #[tokio::test]
  async fn map_corrections_move_submissions_between_the_maps_and_mods_tabs() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    catalog
      .upsert_records(vec![
        record("10", "Custom map", "Maps", None),
        record("11", "Base map replacement", "Maps", None),
        record("12", "Skin", "Skins", None),
        record("13", "Map in the wrong category", "Other", None),
      ])
      .await
      .unwrap();
    async fn tab(catalog: &Catalog, is_map: bool) -> Vec<String> {
      let page = catalog
        .query(CatalogQuery {
          is_map: Some(is_map),
          corrected_map_slugs: vec!["13".to_string()],
          corrected_non_map_slugs: vec!["11".to_string()],
          page_size: 10,
          ..CatalogQuery::default()
        })
        .await
        .unwrap();
      let mut slugs = page
        .items
        .iter()
        .map(|record| record.submission.to_slug().unwrap())
        .collect::<Vec<_>>();
      slugs.sort();
      slugs
    }

    assert_eq!(tab(&catalog, true).await, ["10", "13"]);
    assert_eq!(tab(&catalog, false).await, ["11", "12"]);
  }

  fn authored(slug: &str, name: &str, author: &str, author_remote_id: &str) -> CatalogRecord {
    CatalogRecord {
      author: author.to_string(),
      author_remote_id: Some(author_remote_id.to_string()),
      ..record(slug, name, "Skins", None)
    }
  }

  #[tokio::test]
  async fn authors_match_on_the_author_name_and_total_their_submissions() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut renamed = authored("12", "Third", "former_name", "7");
    renamed.remote_updated_at = 5;
    catalog
      .upsert_records(vec![
        authored("10", "QOL Lock", "civo", "7"),
        authored("snd-10", "Phoon Urn Run", "civo", "7"),
        renamed,
        authored("11", "Civo Tribute", "someone", "8"),
        authored("1000", "Big Mod", "civilian", "9"),
      ])
      .await
      .unwrap();

    let authors = catalog
      .authors(CatalogQuery {
        search: "civ".to_string(),
        ..CatalogQuery::default()
      })
      .await
      .unwrap();

    assert_eq!(
      authors,
      vec![
        CatalogAuthor {
          author_remote_id: "7".to_string(),
          name: "civo".to_string(),
          submission_count: 3,
          download_count: 2 + 6 + 2,
        },
        CatalogAuthor {
          author_remote_id: "9".to_string(),
          name: "civilian".to_string(),
          submission_count: 1,
          download_count: 4,
        },
      ]
    );
  }

  #[tokio::test]
  async fn authors_respect_the_browse_scope() {
    let directory = tempdir().unwrap();
    let catalog = Catalog::open(directory.path().join("catalog.db"), 1)
      .await
      .unwrap();
    let mut nsfw = authored("11", "Hidden", "civo", "8");
    nsfw.is_nsfw = true;
    catalog
      .upsert_records(vec![
        authored("snd-10", "Sound", "civo", "7"),
        nsfw,
        authored("12", "Excluded", "civo", "9"),
      ])
      .await
      .unwrap();

    let authors = catalog
      .authors(CatalogQuery {
        search: "civo".to_string(),
        hide_nsfw: true,
        submission_type: Some(SubmissionType::Mod),
        excluded_slugs: vec!["12".to_string()],
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert!(authors.is_empty());

    let blank = catalog
      .authors(CatalogQuery {
        search: "  ".to_string(),
        ..CatalogQuery::default()
      })
      .await
      .unwrap();
    assert!(blank.is_empty());
  }
}
