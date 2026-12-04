use std::collections::HashSet;

use crate::errors::Error;
use futures::StreamExt;
use reqwest::Url;

use super::network::{fetch_json, invalid, resolve_url};
use super::types::*;
use super::validation::{normalize_listing, validate_release};

const MAX_PAGES: usize = 100;
const MAX_LISTINGS: usize = 10_000;
const MAX_REFRESH_DOCUMENTS: usize = 1_000;
const IMAGE_REQUESTS: usize = 4;

pub(super) async fn browse(summary: NativeSourceSummary) -> Result<NativeSourceBrowse, Error> {
  let listings = bounded_catalog(&summary, 1).await?;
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
    listings: listings
      .into_iter()
      .filter(|listing| listing.availability != NativeSourceAvailability::Removed)
      .map(|listing| NativeSourceBrowseListing {
        image: listing.images.into_iter().next(),
        id: listing.id,
        title: listing.title,
        hero: listing.hero,
        content_type: listing.content_type,
        updated_at: listing.updated_at,
        is_nsfw: listing.is_nsfw,
      })
      .collect(),
  })
}

pub(super) async fn bounded_catalog(
  source: &NativeSourceSummary,
  images_per_listing: usize,
) -> Result<Vec<NativeSourceListing>, Error> {
  tokio::time::timeout(
    std::time::Duration::from_secs(120),
    fetch_catalog(source, images_per_listing),
  )
  .await
  .map_err(|_| {
    invalid("Refresh exceeded its two-minute operation budget; previous catalog retained")
  })?
}

async fn fetch_catalog(
  source: &NativeSourceSummary,
  images_per_listing: usize,
) -> Result<Vec<NativeSourceListing>, Error> {
  let listings = fetch_listings(source).await?;
  hydrate_listing_images(source, listings, images_per_listing).await
}

/// Up to `IMAGE_REQUESTS` listings load images at once, each one image at a
/// time, so a source never has more media requests in flight than its budget.
/// `buffered` yields in catalog order, which keeps the snapshot budget check
/// and each listing's cover image deterministic.
async fn hydrate_listing_images(
  source: &NativeSourceSummary,
  listings: Vec<NativeSourceListing>,
  images_per_listing: usize,
) -> Result<Vec<NativeSourceListing>, Error> {
  let mut hydrated = futures::stream::iter(listings)
    .map(|mut listing| async move {
      let image_urls = std::mem::take(&mut listing.images);
      for url in image_urls.iter().take(images_per_listing) {
        if let Ok(data_url) = super::media::raster_data_url(url, source.allow_local_network).await {
          listing.images.push(data_url);
        }
      }
      listing
    })
    .buffered(IMAGE_REQUESTS);
  let mut listings = Vec::new();
  let mut catalog_bytes = 0;
  while let Some(listing) = hydrated.next().await {
    catalog_bytes += serde_json::to_vec(&listing)
      .map_err(|_| invalid("Could not index listing"))?
      .len();
    if catalog_bytes > 64 * 1024 * 1024 {
      return Err(invalid(
        "Catalog exceeded its 64 MiB normalized snapshot budget",
      ));
    }
    listings.push(listing);
  }
  Ok(listings)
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
