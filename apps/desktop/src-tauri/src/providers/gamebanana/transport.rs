use crate::errors::Error;
use crate::proxy;
use chrono::{DateTime, Utc};
use flate2::read::MultiGzDecoder;
use futures::StreamExt;
use reqwest::header::{ACCEPT_ENCODING, CONTENT_ENCODING, HeaderValue, RETRY_AFTER};
use serde::de::DeserializeOwned;
use std::collections::VecDeque;
use std::io::Read;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::{Mutex, Semaphore};
use tokio_util::sync::CancellationToken;

const USER_AGENT: &str = concat!("DMM/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone)]
pub struct TransportConfig {
  pub connect_timeout: Duration,
  pub total_timeout: Duration,
  pub max_concurrency: usize,
  pub max_requests_per_window: usize,
  pub request_window: Duration,
  pub max_retries: u32,
  pub base_retry_delay: Duration,
  pub max_retry_delay: Duration,
  pub max_response_bytes: usize,
}

impl Default for TransportConfig {
  fn default() -> Self {
    Self {
      connect_timeout: Duration::from_secs(10),
      total_timeout: Duration::from_secs(30),
      max_concurrency: 4,
      // GameBanana documents no limit; other Deadlock mod managers run at 10 req/s without trouble.
      max_requests_per_window: 10,
      request_window: Duration::from_secs(1),
      max_retries: 3,
      base_retry_delay: Duration::from_millis(500),
      max_retry_delay: Duration::from_secs(30),
      max_response_bytes: 5 * 1024 * 1024,
    }
  }
}

#[derive(Clone)]
pub struct GameBananaTransport {
  client: reqwest::Client,
  concurrency: Arc<Semaphore>,
  budget: Arc<RequestBudget>,
  config: TransportConfig,
}

enum ResponseMode {
  Json,
  Batch,
  WithRejections,
}

impl GameBananaTransport {
  pub fn new(config: TransportConfig) -> Result<Self, Error> {
    if config.max_concurrency == 0 || config.max_requests_per_window == 0 {
      return Err(Error::ProviderInvalidResponse(
        "request limits must be greater than zero".to_string(),
      ));
    }

    let client = proxy::build_http_client(|builder| {
      builder
        .user_agent(USER_AGENT)
        .connect_timeout(config.connect_timeout)
        .timeout(config.total_timeout)
        .redirect(reqwest::redirect::Policy::limited(3))
    })?;

    Ok(Self {
      client,
      concurrency: Arc::new(Semaphore::new(config.max_concurrency)),
      budget: Arc::new(RequestBudget::new(
        config.max_requests_per_window,
        config.request_window,
      )),
      config,
    })
  }

  pub async fn get_json<T>(
    &self,
    operation: &'static str,
    url: reqwest::Url,
    cancel: &CancellationToken,
  ) -> Result<T, Error>
  where
    T: DeserializeOwned,
  {
    self
      .fetch(operation, url, cancel, ResponseMode::Json, |response| {
        parse_json_body(&response.body)
      })
      .await
  }

  /// Return None for empty or truncated JSON so the caller can change the requested fields.
  pub(super) async fn get_batch_json(
    &self,
    operation: &'static str,
    url: reqwest::Url,
    cancel: &CancellationToken,
  ) -> Result<Option<serde_json::Value>, Error> {
    self
      .fetch(
        operation,
        url,
        cancel,
        ResponseMode::Batch,
        |response| match parse_json_body(&response.body) {
          Err(error) if error.is_eof() => Ok(None),
          result => result.map(Some),
        },
      )
      .await
  }

  pub async fn get_json_or_rejection<T>(
    &self,
    operation: &'static str,
    url: reqwest::Url,
    cancel: &CancellationToken,
  ) -> Result<ApiResponse<T>, Error>
  where
    T: DeserializeOwned,
  {
    let response = self
      .fetch(operation, url, cancel, ResponseMode::WithRejections, Ok)
      .await?;
    // GameBanana reports some rejections, like Remote Install's NOT_ENROLLED, with HTTP 200.
    let rejection = parse_json_body::<ApiErrorBody>(&response.body)
      .ok()
      .and_then(|body| body.code)
      .filter(|code| !code.trim().is_empty())
      .map(|code| ApiResponse::Rejected { code });
    if let Some(rejection) = rejection {
      return Ok(rejection);
    }
    if response.status.is_success() {
      return parse_json_body(&response.body)
        .map(ApiResponse::Ok)
        .map_err(|error| Error::ProviderInvalidResponse(error.to_string()));
    }
    Err(Error::ProviderInvalidResponse(format!(
      "{operation} failed with HTTP {}",
      response.status
    )))
  }

  async fn fetch<T>(
    &self,
    operation: &'static str,
    url: reqwest::Url,
    cancel: &CancellationToken,
    mode: ResponseMode,
    parse: impl Fn(FetchedBody) -> serde_json::Result<T>,
  ) -> Result<T, Error> {
    for attempt in 0..=self.config.max_retries {
      self.budget.acquire(cancel).await?;
      let permit = tokio::select! {
        _ = cancel.cancelled() => return Err(Error::ProviderCancelled),
        permit = self.concurrency.clone().acquire_owned() => {
          permit.map_err(|_| Error::ProviderUnavailable("request limiter closed".to_string()))?
        }
      };

      let response = tokio::select! {
        _ = cancel.cancelled() => return Err(Error::ProviderCancelled),
        // reqwest is built without its compression features, which would also apply to
        // archive downloads, so this client asks for gzip and decodes it itself.
        response = self.client.get(url.clone()).header(ACCEPT_ENCODING, "gzip").send() => {
          response.map_err(|error| Error::ProviderUnavailable(error_without_url(&error)))?
        }
      };
      let status = response.status();

      if status == reqwest::StatusCode::FORBIDDEN {
        return Err(Error::ProviderRefused);
      }

      if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let retry_after = response
          .headers()
          .get(RETRY_AFTER)
          .and_then(|value| value.to_str().ok())
          .and_then(parse_retry_after)
          .unwrap_or_else(|| retry_delay(&self.config, attempt));
        drop(permit);
        if retry_after > self.config.max_retry_delay || attempt == self.config.max_retries {
          return Err(Error::ProviderRateLimited {
            retry_after_secs: retry_after.as_secs().max(1),
          });
        }
        wait_or_cancel(retry_after, cancel).await?;
        continue;
      }

      if status.is_server_error() {
        drop(permit);
        if attempt == self.config.max_retries {
          return Err(Error::ProviderUnavailable(format!(
            "{operation} failed with HTTP {status}"
          )));
        }
        wait_or_cancel(retry_delay(&self.config, attempt), cancel).await?;
        continue;
      }

      if !(status.is_success()
        || matches!(mode, ResponseMode::WithRejections) && status.is_client_error())
      {
        return Err(Error::ProviderInvalidResponse(format!(
          "{operation} failed with HTTP {status}"
        )));
      }

      if response
        .content_length()
        .is_some_and(|size| size > self.config.max_response_bytes as u64)
      {
        return Err(Error::ProviderResponseTooLarge {
          limit: self.config.max_response_bytes,
        });
      }

      let content_encoding = response.headers().get(CONTENT_ENCODING).cloned();
      let mut body = Vec::new();
      let mut stream = response.bytes_stream();
      while let Some(chunk) = tokio::select! {
        _ = cancel.cancelled() => return Err(Error::ProviderCancelled),
        chunk = stream.next() => chunk,
      } {
        let chunk = chunk.map_err(|error| Error::ProviderUnavailable(error_without_url(&error)))?;
        if body.len().saturating_add(chunk.len()) > self.config.max_response_bytes {
          return Err(Error::ProviderResponseTooLarge {
            limit: self.config.max_response_bytes,
          });
        }
        body.extend_from_slice(&chunk);
      }
      drop(permit);
      let body = decode_body(
        operation,
        content_encoding.as_ref(),
        body,
        self.config.max_response_bytes,
      )?;

      // GameBanana sometimes sends HTTP 200 with an empty body or a partial JSON document.
      if status.is_success() && !matches!(mode, ResponseMode::Batch) && body.trim_ascii().is_empty()
      {
        if attempt == self.config.max_retries {
          return Err(Error::ProviderUnavailable(format!(
            "{operation} returned an empty response"
          )));
        }
      } else {
        match parse(FetchedBody { status, body }) {
          Ok(value) => return Ok(value),
          Err(error) if error.is_eof() && attempt < self.config.max_retries => {}
          Err(error) => return Err(Error::ProviderInvalidResponse(error.to_string())),
        }
      }
      wait_or_cancel(retry_delay(&self.config, attempt), cancel).await?;
    }

    Err(Error::ProviderUnavailable(format!(
      "{operation} exhausted its retry budget"
    )))
  }
}

pub enum ApiResponse<T> {
  Ok(T),
  Rejected { code: String },
}

struct FetchedBody {
  status: reqwest::StatusCode,
  body: Vec<u8>,
}

#[derive(serde::Deserialize)]
struct ApiErrorBody {
  #[serde(rename = "_sErrorCode", default)]
  code: Option<String>,
}

fn decode_body(
  operation: &str,
  content_encoding: Option<&HeaderValue>,
  body: Vec<u8>,
  max_bytes: usize,
) -> Result<Vec<u8>, Error> {
  // An empty body is not valid gzip; passing it through lets the empty-200 retry handle it.
  if body.is_empty()
    || !content_encoding
      .is_some_and(|value| value.as_bytes().trim_ascii().eq_ignore_ascii_case(b"gzip"))
  {
    return Ok(body);
  }
  let mut decoded = Vec::new();
  // Reading one byte past the limit tells a body at the limit from one over it.
  MultiGzDecoder::new(body.as_slice())
    .take(max_bytes as u64 + 1)
    .read_to_end(&mut decoded)
    .map_err(|_| Error::ProviderInvalidResponse(format!("{operation} response decoding failed")))?;
  if decoded.len() > max_bytes {
    return Err(Error::ProviderResponseTooLarge { limit: max_bytes });
  }
  Ok(decoded)
}

fn parse_json_body<T: DeserializeOwned>(body: &[u8]) -> serde_json::Result<T> {
  serde_json::from_slice(body).or_else(|error| {
    // GameBanana occasionally prints PHP warnings ahead of the JSON payload.
    // The payload itself still starts on its own line, so retry from there.
    body
      .iter()
      .enumerate()
      .find(|(index, byte)| *index > 0 && matches!(byte, b'{' | b'[') && body[index - 1] == b'\n')
      .and_then(|(index, _)| serde_json::from_slice(&body[index..]).ok())
      .ok_or(error)
  })
}

struct RequestBudget {
  limit: usize,
  window: Duration,
  requests: Mutex<VecDeque<Instant>>,
}

impl RequestBudget {
  fn new(limit: usize, window: Duration) -> Self {
    Self {
      limit,
      window,
      requests: Mutex::new(VecDeque::with_capacity(limit)),
    }
  }

  async fn acquire(&self, cancel: &CancellationToken) -> Result<(), Error> {
    loop {
      let wait = {
        let mut requests = self.requests.lock().await;
        if cancel.is_cancelled() {
          return Err(Error::ProviderCancelled);
        }
        let now = Instant::now();
        while requests
          .front()
          .is_some_and(|timestamp| now.duration_since(*timestamp) >= self.window)
        {
          requests.pop_front();
        }

        if requests.len() < self.limit {
          requests.push_back(now);
          return Ok(());
        }

        requests
          .front()
          .map(|timestamp| self.window.saturating_sub(now.duration_since(*timestamp)))
          .unwrap_or_default()
      };

      wait_or_cancel(wait, cancel).await?;
    }
  }
}

fn retry_delay(config: &TransportConfig, attempt: u32) -> Duration {
  let multiplier = 1u32.checked_shl(attempt.min(16)).unwrap_or(u32::MAX);
  let exponential = config
    .base_retry_delay
    .saturating_mul(multiplier)
    .min(config.max_retry_delay);
  let jitter_ceiling = config.base_retry_delay.as_millis().max(1) as u64;
  let jitter_seed = SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap_or_default()
    .subsec_nanos() as u64;
  exponential
    .saturating_add(Duration::from_millis(jitter_seed % jitter_ceiling))
    .min(config.max_retry_delay)
}

fn parse_retry_after(value: &str) -> Option<Duration> {
  if let Ok(seconds) = value.trim().parse::<u64>() {
    return Some(Duration::from_secs(seconds));
  }

  let deadline = DateTime::parse_from_rfc2822(value)
    .ok()?
    .with_timezone(&Utc);
  let seconds = deadline.signed_duration_since(Utc::now()).num_seconds();
  Some(Duration::from_secs(seconds.max(0) as u64))
}

async fn wait_or_cancel(duration: Duration, cancel: &CancellationToken) -> Result<(), Error> {
  tokio::select! {
    _ = cancel.cancelled() => Err(Error::ProviderCancelled),
    _ = tokio::time::sleep(duration) => Ok(()),
  }
}

fn error_without_url(error: &reqwest::Error) -> String {
  if error.is_timeout() {
    "request timed out".to_string()
  } else if error.is_connect() {
    "connection failed".to_string()
  } else if error.is_decode() {
    "response decoding failed".to_string()
  } else {
    "request failed".to_string()
  }
}

#[cfg(test)]
mod tests {
  use super::{
    ApiResponse, GameBananaTransport, RequestBudget, TransportConfig, parse_json_body,
    parse_retry_after, retry_delay,
  };
  use crate::errors::Error;
  use crate::providers::SubmissionRef;
  use crate::providers::gamebanana::GameBananaClient;
  use flate2::Compression;
  use flate2::write::GzEncoder;
  use serde_json::{Value, json};
  use std::io::Write;
  use std::sync::Arc;
  use std::time::Duration;
  use tokio::io::{AsyncReadExt, AsyncWriteExt};
  use tokio::net::TcpListener;
  use tokio::task::JoinHandle;
  use tokio_util::sync::CancellationToken;

  #[test]
  fn retry_after_supports_seconds_and_http_dates() {
    assert_eq!(parse_retry_after("12"), Some(Duration::from_secs(12)));
    assert_eq!(
      parse_retry_after("Wed, 21 Oct 2015 07:28:00 GMT"),
      Some(Duration::ZERO)
    );
    assert_eq!(parse_retry_after("soon"), None);
  }

  #[test]
  fn exponential_backoff_is_jittered_but_capped() {
    let config = TransportConfig {
      base_retry_delay: Duration::from_millis(100),
      max_retry_delay: Duration::from_millis(450),
      ..TransportConfig::default()
    };

    assert!(
      (Duration::from_millis(100)..Duration::from_millis(200)).contains(&retry_delay(&config, 0))
    );
    assert!(
      (Duration::from_millis(200)..Duration::from_millis(300)).contains(&retry_delay(&config, 1))
    );
    assert_eq!(retry_delay(&config, 8), Duration::from_millis(450));
  }

  #[tokio::test]
  async fn cancelled_budget_wait_stops_without_consuming_another_slot() {
    let budget = Arc::new(RequestBudget::new(1, Duration::from_secs(60)));
    let cancel = CancellationToken::new();
    budget.acquire(&cancel).await.unwrap();

    let waiting_budget = Arc::clone(&budget);
    let waiting_cancel = cancel.clone();
    let waiter = tokio::spawn(async move { waiting_budget.acquire(&waiting_cancel).await });
    cancel.cancel();

    assert!(matches!(
      waiter.await.unwrap(),
      Err(crate::errors::Error::ProviderCancelled)
    ));

    let available = RequestBudget::new(1, Duration::from_secs(60));
    assert!(matches!(
      available.acquire(&cancel).await,
      Err(Error::ProviderCancelled)
    ));
    assert!(available.requests.lock().await.is_empty());
  }

  #[tokio::test]
  async fn maps_provider_statuses_without_exposing_response_bodies() {
    let config = TransportConfig {
      max_retries: 0,
      ..TransportConfig::default()
    };
    let transport = GameBananaTransport::new(config).unwrap();
    let cancel = CancellationToken::new();

    let forbidden = serve_once("HTTP/1.1 403 Forbidden\r\nContent-Length: 6\r\n\r\nsecret").await;
    let result = transport
      .get_json::<Value>("profile", forbidden, &cancel)
      .await;
    assert!(matches!(result, Err(Error::ProviderRefused)), "{result:?}");

    let limited =
      serve_once("HTTP/1.1 429 Too Many Requests\r\nRetry-After: 7\r\nContent-Length: 0\r\n\r\n")
        .await;
    let result = transport
      .get_json::<Value>("profile", limited, &cancel)
      .await;
    assert!(matches!(
      result,
      Err(Error::ProviderRateLimited {
        retry_after_secs: 7
      })
    ));

    let unavailable =
      serve_once("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 9\r\n\r\nsensitive").await;
    let result = transport
      .get_json::<Value>("profile", unavailable, &cancel)
      .await;
    assert!(
      matches!(result, Err(Error::ProviderUnavailable(message)) if !message.contains("sensitive"))
    );
  }

  #[tokio::test]
  async fn does_not_wait_for_retry_after_beyond_the_configured_limit() {
    let config = TransportConfig {
      max_retries: 1,
      max_retry_delay: Duration::from_secs(1),
      ..TransportConfig::default()
    };
    let transport = GameBananaTransport::new(config).unwrap();
    let cancel = CancellationToken::new();
    let limited =
      serve_once("HTTP/1.1 429 Too Many Requests\r\nRetry-After: 120\r\nContent-Length: 0\r\n\r\n")
        .await;

    let result = transport
      .get_json::<Value>("profile", limited, &cancel)
      .await;

    assert!(matches!(
      result,
      Err(Error::ProviderRateLimited {
        retry_after_secs: 120
      })
    ));
  }

  #[tokio::test]
  async fn rejects_invalid_or_oversized_responses() {
    let config = TransportConfig {
      max_retries: 0,
      max_response_bytes: 4,
      ..TransportConfig::default()
    };
    let transport = GameBananaTransport::new(config).unwrap();
    let cancel = CancellationToken::new();

    let oversized = serve_once("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\n12345").await;
    let result = transport
      .get_json::<Value>("profile", oversized, &cancel)
      .await;
    assert!(
      matches!(result, Err(Error::ProviderResponseTooLarge { limit: 4 })),
      "{result:?}"
    );

    // The limit also applies to the decoded body.
    let decoded_limit = GameBananaTransport::new(TransportConfig {
      max_retries: 0,
      max_response_bytes: 64,
      ..TransportConfig::default()
    })
    .unwrap();
    let expands = gzip(format!("\"{}\"", "a".repeat(1_000)).as_bytes());
    assert!(expands.len() <= 64);
    let (expanding, _) = serve_with(1, move |_, _| http_ok(Some("gzip"), &expands)).await;
    let result = decoded_limit
      .get_json::<Value>("profile", expanding, &cancel)
      .await;
    assert!(
      matches!(result, Err(Error::ProviderResponseTooLarge { limit: 64 })),
      "{result:?}"
    );

    let empty = serve_once("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n").await;
    let result = transport.get_json::<Value>("profile", empty, &cancel).await;
    assert!(
      matches!(result, Err(Error::ProviderUnavailable(_))),
      "{result:?}"
    );

    let empty_gzip =
      serve_once("HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: 0\r\n\r\n").await;
    let result = transport
      .get_json::<Value>("profile", empty_gzip, &cancel)
      .await;
    assert!(
      matches!(result, Err(Error::ProviderUnavailable(_))),
      "{result:?}"
    );
  }

  #[tokio::test]
  async fn empty_and_truncated_json_share_the_request_retry_budget() {
    let transport = GameBananaTransport::new(TransportConfig {
      max_retries: 2,
      base_retry_delay: Duration::ZERO,
      ..TransportConfig::default()
    })
    .unwrap();
    let cancel = CancellationToken::new();
    let (url, _) = serve_with(3, |attempt, _| {
      let bodies = ["", "[[\"partial", "[[\"complete\"]]"];
      http_ok(None, bodies[attempt].as_bytes())
    })
    .await;
    let payload = transport
      .get_json::<Value>("bulk hydration", url, &cancel)
      .await
      .unwrap();
    assert_eq!(payload, json!([["complete"]]));

    let (url, _) = serve_with(3, |attempt, _| {
      let bodies = ["{\"_aRecords\":[", "", "{\"_aRecords\":["];
      http_ok(None, bodies[attempt].as_bytes())
    })
    .await;
    let result = transport.get_json::<Value>("index", url, &cancel).await;
    assert!(
      matches!(result, Err(Error::ProviderInvalidResponse(_))),
      "{result:?}"
    );

    let invalid = serve_once("HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nnope").await;
    let result = transport.get_json::<Value>("index", invalid, &cancel).await;
    assert!(matches!(result, Err(Error::ProviderInvalidResponse(_))));
  }

  #[tokio::test]
  async fn incomplete_batches_fall_back_to_summaries_without_shifting_missing_records() {
    let submissions = ["11", "12", "13"].map(|id| SubmissionRef::parse_slug(id).unwrap());
    for incomplete in ["", r#"[["First",1,"","","Summary","truncated"#] {
      let (url, _) = serve_with(2, move |attempt, request| {
        let body = if request.contains("%2Ctext%2C") {
          incomplete
        } else {
          assert_eq!(attempt, 1);
          r#"[["First",1,"","","Summary",[{"_idRow":7,"_tsDateAdded":123}]],null,["Last",3,"","","",[]]]"#
        };
        http_ok(None, body.as_bytes())
      })
      .await;
      let base = url.join("/").unwrap().to_string();
      let client =
        GameBananaClient::with_base_and_config(base.clone(), base, TransportConfig::default())
          .unwrap();
      let records = client
        .bulk_hydrate(&submissions, &CancellationToken::new())
        .await
        .unwrap();
      assert_eq!(records.len(), 3);
      let first = records[0].as_ref().unwrap();
      assert_eq!(first.description, "Summary");
      assert!(first.text.is_empty());
      assert_eq!(first.files_updated_at, Some(123));
      assert!(records[1].is_none());
      assert_eq!(records[2].as_ref().unwrap().name, "Last");
    }
  }

  #[tokio::test]
  async fn asks_for_gzip_and_decodes_it() {
    let transport = GameBananaTransport::new(TransportConfig::default()).unwrap();
    let cancel = CancellationToken::new();
    let record =
      json!({ "_sName": "Example mod", "_sProfileUrl": "https://gamebanana.com/mods/1" });
    let plain = serde_json::to_vec(&json!({ "_aRecords": vec![record; 50] })).unwrap();
    let plain_len = plain.len();
    // Like GameBanana: gzip only for a client that asks for it, plain JSON otherwise.
    let (url, sent) = serve_with(1, move |_, request| {
      let accepts_gzip = request.lines().any(|line| {
        line.split_once(':').is_some_and(|(name, value)| {
          name.eq_ignore_ascii_case("accept-encoding") && value.contains("gzip")
        })
      });
      if accepts_gzip {
        http_ok(Some("gzip"), &gzip(&plain))
      } else {
        http_ok(None, &plain)
      }
    })
    .await;

    let value = transport
      .get_json::<Value>("index", url, &cancel)
      .await
      .unwrap();

    assert_eq!(value["_aRecords"].as_array().map(Vec::len), Some(50));
    let sent = sent.await.unwrap();
    assert!(
      sent < plain_len / 4,
      "sent {sent} bytes for {plain_len} bytes of JSON"
    );
  }

  #[test]
  fn json_payloads_survive_leading_php_warnings() {
    let body = b"\nWarning: Undefined array key \"images\" in /x.php on line 87\n{\"a\":[1]}";
    let value: Value = parse_json_body(body).unwrap();
    assert_eq!(value["a"][0], 1);
    assert!(parse_json_body::<Value>(b"Warning: nope").is_err());
  }

  #[tokio::test]
  async fn client_errors_expose_only_the_provider_error_code() {
    let config = TransportConfig {
      max_retries: 0,
      ..TransportConfig::default()
    };
    let transport = GameBananaTransport::new(config).unwrap();
    let cancel = CancellationToken::new();

    let hidden = serve_once(
      "HTTP/1.1 400 Bad Request\r\nContent-Length: 37\r\n\r\n{\"_sErrorCode\":\"COMMENT_MODE_HIDDEN\"}",
    )
    .await;
    let result = transport
      .get_json_or_rejection::<Value>("posts", hidden, &cancel)
      .await;
    assert!(matches!(&result, Ok(ApiResponse::Rejected { code }) if code == "COMMENT_MODE_HIDDEN"));

    let not_enrolled =
      serve_once("HTTP/1.1 200 OK\r\nContent-Length: 30\r\n\r\n{\"_sErrorCode\":\"NOT_ENROLLED\"}")
        .await;
    let result = transport
      .get_json_or_rejection::<Vec<String>>("remote install queue", not_enrolled, &cancel)
      .await;
    assert!(matches!(&result, Ok(ApiResponse::Rejected { code }) if code == "NOT_ENROLLED"));

    let opaque = serve_once("HTTP/1.1 400 Bad Request\r\nContent-Length: 6\r\n\r\nsecret").await;
    let result = transport
      .get_json_or_rejection::<Value>("posts", opaque, &cancel)
      .await;
    assert!(
      matches!(result, Err(Error::ProviderInvalidResponse(message)) if !message.contains("secret"))
    );
  }

  async fn serve_once(response: &'static str) -> reqwest::Url {
    serve_with(1, move |_, _| response.as_bytes().to_vec())
      .await
      .0
  }

  async fn serve_with(
    requests: usize,
    mut respond: impl FnMut(usize, &str) -> Vec<u8> + Send + 'static,
  ) -> (reqwest::Url, JoinHandle<usize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let sent = tokio::spawn(async move {
      let mut sent = 0;
      for attempt in 0..requests {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut request = Vec::new();
        while !request.windows(4).any(|window| window == b"\r\n\r\n") {
          let mut chunk = [0; 256];
          let read = stream.read(&mut chunk).await.unwrap();
          if read == 0 {
            break;
          }
          request.extend_from_slice(&chunk[..read]);
        }
        let response = respond(attempt, &String::from_utf8_lossy(&request));
        stream.write_all(&response).await.unwrap();
        stream.shutdown().await.unwrap();
        sent += response.len();
      }
      sent
    });

    (
      reqwest::Url::parse(&format!("http://{address}/fixture")).unwrap(),
      sent,
    )
  }

  fn gzip(body: &[u8]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(body).unwrap();
    encoder.finish().unwrap()
  }

  fn http_ok(content_encoding: Option<&str>, body: &[u8]) -> Vec<u8> {
    let encoding = content_encoding
      .map(|encoding| format!("Content-Encoding: {encoding}\r\n"))
      .unwrap_or_default();
    let mut response = format!(
      "HTTP/1.1 200 OK\r\n{encoding}Connection: close\r\nContent-Length: {}\r\n\r\n",
      body.len()
    )
    .into_bytes();
    response.extend_from_slice(body);
    response
  }
}
