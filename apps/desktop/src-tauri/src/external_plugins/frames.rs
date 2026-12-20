//! The app embeds a trusted relay. Its frame-src policy restricts every
//! navigation of the opaque guest to this view's assets, including navigation
//! initiated by the guest. CEF only offers navigation cancellation for the
//! main frame. Neither document gets to choose the plugin for a host call.

use crate::app_runtime::AppRuntime;
use dmm_plugin_runtime::PluginHost;
use std::path::Path;
use std::sync::Arc;
use tauri::Manager;
use tauri::http::{Request, Response, StatusCode, header};

pub const PROTOCOL: &str = "dmm-plugin";

/// Module scripts from an opaque origin are CORS requests, hence the
/// allow-origin header on every response.
const CONTENT_SECURITY_POLICY: &str = "default-src 'none'; \
  script-src http://dmm-plugin.localhost; \
  style-src http://dmm-plugin.localhost 'unsafe-inline'; \
  img-src http://dmm-plugin.localhost data: blob:; \
  font-src http://dmm-plugin.localhost data:; \
  media-src http://dmm-plugin.localhost blob:; \
  connect-src 'none'; manifest-src 'none'; worker-src 'none'; frame-src 'none'; \
  child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; \
  frame-ancestors http://localhost:1420 http://tauri.localhost http://dmm-plugin.localhost; sandbox allow-scripts";

fn content_type(path: &Path) -> &'static str {
  match path
    .extension()
    .and_then(|extension| extension.to_str())
    .map(str::to_ascii_lowercase)
    .as_deref()
  {
    Some("html") => "text/html; charset=utf-8",
    Some("js" | "mjs") => "text/javascript; charset=utf-8",
    Some("css") => "text/css; charset=utf-8",
    Some("json" | "map") => "application/json",
    Some("svg") => "image/svg+xml",
    Some("png") => "image/png",
    Some("jpg" | "jpeg") => "image/jpeg",
    Some("gif") => "image/gif",
    Some("webp") => "image/webp",
    Some("ico") => "image/x-icon",
    Some("woff2") => "font/woff2",
    Some("woff") => "font/woff",
    Some("ttf") => "font/ttf",
    Some("txt") => "text/plain; charset=utf-8",
    _ => "application/octet-stream",
  }
}

fn respond(
  status: StatusCode,
  content_type: &str,
  policy: &str,
  body: Vec<u8>,
) -> Response<Vec<u8>> {
  Response::builder()
    .status(status)
    .header(header::CONTENT_TYPE, content_type)
    .header(header::CONTENT_SECURITY_POLICY, policy)
    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
    .header("Cross-Origin-Resource-Policy", "cross-origin")
    .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
    .header(header::REFERRER_POLICY, "no-referrer")
    .header(header::CACHE_CONTROL, "no-store")
    .body(body)
    .unwrap_or_default()
}

fn denied(status: StatusCode) -> Response<Vec<u8>> {
  respond(
    status,
    "text/plain; charset=utf-8",
    CONTENT_SECURITY_POLICY,
    Vec::new(),
  )
}

fn relay(token: &str, head: bool) -> Response<Vec<u8>> {
  let policy = format!(
    "default-src 'none'; script-src http://dmm-plugin.localhost/relay.js; \
     style-src 'unsafe-inline'; frame-src http://dmm-plugin.localhost/frame/{token}/; \
     base-uri 'none'; form-action 'none'; frame-ancestors http://localhost:1420 http://tauri.localhost"
  );
  let body = if head {
    Vec::new()
  } else {
    include_bytes!("relay.html").to_vec()
  };
  respond(StatusCode::OK, "text/html; charset=utf-8", &policy, body)
}

pub fn serve(host: &PluginHost, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
  if request.method() != tauri::http::Method::GET && request.method() != tauri::http::Method::HEAD {
    return denied(StatusCode::METHOD_NOT_ALLOWED);
  }
  let Ok(path) = urlencoding::decode(request.uri().path()) else {
    return denied(StatusCode::NOT_FOUND);
  };
  let head = request.method() == tauri::http::Method::HEAD;
  if path == "/relay.js" {
    let script = if head {
      Vec::new()
    } else {
      include_bytes!("relay.js").to_vec()
    };
    return respond(
      StatusCode::OK,
      "text/javascript; charset=utf-8",
      CONTENT_SECURITY_POLICY,
      script,
    );
  }
  let Some((route, rest)) = path.trim_start_matches('/').split_once('/') else {
    return denied(StatusCode::NOT_FOUND);
  };
  let Some((token, path)) = rest.split_once('/') else {
    return denied(StatusCode::NOT_FOUND);
  };
  let Ok(view) = host.view_session(token) else {
    return denied(StatusCode::FORBIDDEN);
  };
  match route {
    "host" if path.is_empty() => return relay(&view.token, head),
    "frame" => (),
    _ => return denied(StatusCode::NOT_FOUND),
  }
  let path = if path.is_empty() { &view.entry } else { path };
  match host.read_view_asset(&view.plugin_id, view.generation, path) {
    Ok(Some(asset)) => {
      let bytes = if head { Vec::new() } else { asset.bytes };
      respond(
        StatusCode::OK,
        content_type(&asset.path),
        CONTENT_SECURITY_POLICY,
        bytes,
      )
    }
    Ok(None) => denied(StatusCode::NOT_FOUND),
    Err(_) => denied(StatusCode::FORBIDDEN),
  }
}

pub fn register(builder: tauri::Builder<AppRuntime>) -> tauri::Builder<AppRuntime> {
  builder.register_asynchronous_uri_scheme_protocol(PROTOCOL, |context, request, responder| {
    let app = context.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
      let response = match app.try_state::<Arc<PluginHost>>() {
        Some(host) => serve(&host, &request),
        None => denied(StatusCode::SERVICE_UNAVAILABLE),
      };
      responder.respond(response);
    });
  })
}
