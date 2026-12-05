use std::collections::HashSet;
use std::time::Duration;

use crate::errors::Error;
use futures::StreamExt;
use reqwest::Url;

use super::network::{fetch_json, invalid, resolve_url};
use super::types::*;
use super::validation::{normalize_listing, validate_release};

const MAX_PAGES: usize = 100;
const MAX_LISTINGS: usize = 10_000;
const MAX_REFRESH_DOCUMENTS: usize = 1_000;
const MAX_SNAPSHOT_BYTES: usize = 64 * 1024 * 1024;
const MAX_BROWSE_COVER_BYTES: usize = 32 * 1024 * 1024;
const LISTING_IMAGES: usize = 4;
const IMAGE_REQUESTS: usize = 4;
const BROWSE_COVER_DEADLINE: Duration = Duration::from_secs(30);

pub(super) async fn browse(summary: NativeSourceSummary) -> Result<NativeSourceBrowse, Error> {
  let listings = browse_listings(&summary).await?;
  let NativeSourceSummary {
    accepted_origin,
    descriptor,
    ..
  } = summary;
  Ok(NativeSourceBrowse {
    source_id: descriptor.source_id,
    name: descriptor.name,
    description: descriptor.description,
    accepted_origin,
    download_origins: descriptor.network_origins.downloads,
    listings,
  })
}

async fn browse_listings(
  source: &NativeSourceSummary,
) -> Result<Vec<NativeSourceBrowseListing>, Error> {
  let mut listings = within_operation_budget(
    fetch_listings(source),
    "Browsing exceeded its two-minute operation budget",
  )
  .await?;
  listings.retain(|listing| listing.availability != NativeSourceAvailability::Removed);
  let cover_urls = listings
    .iter()
    .map(|listing| listing.images.first().cloned())
    .collect();
  let covers = fetch_covers(source, cover_urls).await;
  Ok(
    listings
      .into_iter()
      .zip(covers.into_iter().chain(std::iter::repeat(None)))
      .map(|(listing, image)| NativeSourceBrowseListing {
        image,
        id: listing.id,
        title: listing.title,
        hero: listing.hero,
        content_type: listing.content_type,
        updated_at: listing.updated_at,
        is_nsfw: listing.is_nsfw,
      })
      .collect(),
  )
}

/// Covers load in catalog order until the next one would exceed the cover
/// byte budget or the cover deadline passes. Listings after that point are
/// browsed without an image.
async fn fetch_covers(
  source: &NativeSourceSummary,
  cover_urls: Vec<Option<String>>,
) -> Vec<Option<String>> {
  let mut requests = futures::stream::iter(cover_urls)
    .map(|url| async move {
      super::media::raster_data_url(&url?, source.allow_local_network)
        .await
        .ok()
    })
    .buffered(IMAGE_REQUESTS);
  let deadline = tokio::time::Instant::now() + BROWSE_COVER_DEADLINE;
  let mut covers = Vec::new();
  let mut cover_bytes = 0;
  while let Ok(Some(cover)) = tokio::time::timeout_at(deadline, requests.next()).await {
    cover_bytes += cover.as_ref().map_or(0, String::len);
    if cover_bytes > MAX_BROWSE_COVER_BYTES {
      break;
    }
    covers.push(cover);
  }
  covers
}

pub(super) async fn bounded_catalog(
  source: &NativeSourceSummary,
) -> Result<Vec<NativeSourceListing>, Error> {
  within_operation_budget(
    async {
      let listings = fetch_listings(source).await?;
      hydrate_listing_images(source, listings).await
    },
    "Refresh exceeded its two-minute operation budget; previous catalog retained",
  )
  .await
}

async fn within_operation_budget<T>(
  operation: impl Future<Output = Result<T, Error>>,
  timeout_message: &str,
) -> Result<T, Error> {
  tokio::time::timeout(Duration::from_secs(120), operation)
    .await
    .map_err(|_| invalid(timeout_message))?
}

/// Up to `IMAGE_REQUESTS` listings load images at once, each one image at a
/// time, so a source never has more media requests in flight than its budget.
/// `buffered` yields in catalog order, which keeps the snapshot budget check
/// deterministic.
async fn hydrate_listing_images(
  source: &NativeSourceSummary,
  listings: Vec<NativeSourceListing>,
) -> Result<Vec<NativeSourceListing>, Error> {
  let mut hydrated = futures::stream::iter(listings)
    .map(|mut listing| async move {
      let image_urls = std::mem::take(&mut listing.images);
      for url in image_urls.iter().take(LISTING_IMAGES) {
        if let Ok(data_url) = super::media::raster_data_url(url, source.allow_local_network).await {
          listing.images.push(data_url);
        }
      }
      listing
    })
    .buffered(IMAGE_REQUESTS);
  let mut listings = Vec::new();
  let mut snapshot_bytes = 0;
  while let Some(listing) = hydrated.next().await {
    count_snapshot_bytes(&mut snapshot_bytes, &listing)?;
    listings.push(listing);
  }
  Ok(listings)
}

fn count_snapshot_bytes(total: &mut usize, listing: &NativeSourceListing) -> Result<(), Error> {
  *total += serde_json::to_vec(listing)
    .map_err(|_| invalid("Could not index listing"))?
    .len();
  if *total > MAX_SNAPSHOT_BYTES {
    return Err(invalid(
      "Catalog exceeded its 64 MiB normalized snapshot budget",
    ));
  }
  Ok(())
}

async fn fetch_listings(source: &NativeSourceSummary) -> Result<Vec<NativeSourceListing>, Error> {
  let descriptor_url =
    Url::parse(&source.descriptor_url).map_err(|_| invalid("Invalid descriptor locator"))?;
  let (initial_url, is_static) = match &source.descriptor.catalog {
    NativeSourceCatalog::Static { index_url } => (index_url, true),
    NativeSourceCatalog::Api { list_url, .. } => (list_url, false),
  };
  let initial_url = Url::parse(initial_url).map_err(|_| invalid("Invalid catalog URL"))?;
  let mut next_url = initial_url.clone();
  let mut visited = HashSet::new();
  let mut snapshot: Option<String> = None;
  let mut listings = Vec::new();
  let mut ids = HashSet::new();
  let mut documents = 0;
  let mut metadata_bytes = 0;
  for _ in 0..MAX_PAGES {
    if !visited.insert(next_url.to_string()) {
      return Err(invalid("Catalog pagination repeated a URL or cursor"));
    }
    let page: CatalogPage = fetch_json(&next_url, source.allow_local_network).await?;
    documents += 1;
    if is_static {
      let id = page
        .snapshot_id
        .as_ref()
        .filter(|id| !id.is_empty())
        .ok_or_else(|| invalid("Static catalog pages need a snapshotId"))?;
      if snapshot.as_ref().is_some_and(|previous| previous != id) {
        return Err(invalid("Static catalog pages disagree about snapshotId"));
      }
      snapshot = Some(id.clone());
    }
    if listings.len() + page.items.len() > MAX_LISTINGS {
      return Err(invalid("Catalog exceeds the 10000-listing limit"));
    }
    for mut listing in page.items {
      normalize_listing(&mut listing, &next_url, source)?;
      if !ids.insert(listing.id.clone()) {
        return Err(invalid(
          "Listing IDs must be unique across the complete snapshot",
        ));
      }
      let detail_url = listing
        .detail_url
        .clone()
        .or_else(|| match &source.descriptor.catalog {
          NativeSourceCatalog::Api {
            detail_url_template: Some(template),
            ..
          } => Some(expand_listing_template(template, &listing.id)),
          _ => None,
        });
      if let Some(detail_url) = detail_url {
        let url = resolve_url(
          &descriptor_url,
          &detail_url,
          &source.descriptor.network_origins.api,
          source.allow_local_network,
        )?;
        let mut detail: NativeSourceListing = fetch_json(&url, source.allow_local_network).await?;
        documents += 1;
        if detail.id != listing.id {
          return Err(invalid("Detail listing ID does not match its index record"));
        }
        normalize_listing(&mut detail, &url, source)?;
        listing = detail;
      }
      if let Some(release_url) = &listing.release_url {
        if listing.release.is_some() {
          return Err(invalid(
            "Listing cannot embed a release and also link a release document",
          ));
        }
        let url = resolve_url(
          &next_url,
          release_url,
          &source.descriptor.network_origins.api,
          source.allow_local_network,
        )?;
        let mut release: NativeSourceRelease = fetch_json(&url, source.allow_local_network).await?;
        documents += 1;
        validate_release(&mut release, &url, source)?;
        listing.release = Some(release);
      }
      if listing.availability == NativeSourceAvailability::Available && listing.release.is_none() {
        return Err(invalid("Available listings require an installable release"));
      }
      if documents > MAX_REFRESH_DOCUMENTS {
        return Err(invalid(
          "Refresh exceeded its 1000-document budget; previous catalog retained",
        ));
      }
      count_snapshot_bytes(&mut metadata_bytes, &listing)?;
      listings.push(listing);
    }
    let continuation = if is_static {
      page
        .next_url
        .map(|value| {
          resolve_url(
            &next_url,
            &value,
            &source.descriptor.network_origins.api,
            source.allow_local_network,
          )
        })
        .transpose()?
    } else {
      match page.next_cursor {
        CatalogCursor::Missing => {
          return Err(invalid(
            "Native API pages must explicitly terminate with nextCursor: null",
          ));
        }
        CatalogCursor::Done => None,
        CatalogCursor::Next(cursor) => {
          if cursor.is_empty() || cursor.len() > 8192 {
            return Err(invalid("API cursor is empty or exceeds its safety limit"));
          }
          let mut url = initial_url.clone();
          url
            .query_pairs_mut()
            .append_pair("cursor", &cursor)
            .append_pair("limit", "100");
          Some(url)
        }
      }
    };
    match continuation {
      Some(url) => next_url = url,
      None => return Ok(listings),
    }
  }
  Err(invalid(
    "Catalog pagination exceeded its 100-page budget; previous catalog retained",
  ))
}

/// Validated templates are stored joined to their base URL, which percent-
/// encodes the braces, so both spellings are expanded.
pub(super) fn expand_listing_template(template: &str, listing_id: &str) -> String {
  let id = urlencoding::encode(listing_id);
  template
    .replace("%7BlistingId%7D", &id)
    .replace("{listingId}", &id)
}
