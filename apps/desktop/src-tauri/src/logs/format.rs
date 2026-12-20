use std::borrow::Cow;
use std::fmt::{Arguments, Write};

use log::kv::{Key, Value, VisitSource};
use log::{Level, Record};
use tauri_plugin_log::WEBVIEW_TARGET;
use tauri_plugin_log::fern::FormatCallback;

const CRATE_PREFIX: &str = "desktop_lib::";
const MODULE_KEY: &str = "module";
const SOURCE_WIDTH: usize = 24;

const RESET: &str = "\x1b[0m";
const DIM: &str = "\x1b[2m";
const BOLD: &str = "\x1b[1m";
const RED: &str = "\x1b[31m";
const GREEN: &str = "\x1b[32m";
const YELLOW: &str = "\x1b[33m";
const BLUE: &str = "\x1b[34m";
const MAGENTA: &str = "\x1b[35m";
const CYAN: &str = "\x1b[36m";

// fern's finish() rebuilds the record without its key-values. Leave the
// original record intact until the stdout and file formatters run.
pub fn passthrough(_: FormatCallback, _: &Arguments, _: &Record) {}

pub fn plain(out: FormatCallback, message: &Arguments, record: &Record) {
  let (source, _) = source(record);
  out.finish(format_args!(
    "{}[{source}][{}] {message}{}",
    chrono::Utc::now().format("[%Y-%m-%d][%H:%M:%S%.3f]"),
    record.level(),
    fields(record),
  ));
}

/// Colored, compact layout for the dev terminal.
pub fn pretty(out: FormatCallback, message: &Arguments, record: &Record) {
  let (source, source_color) = source(record);
  let (ellipsis, source) = truncate_start(&source, SOURCE_WIDTH);
  let source_width = SOURCE_WIDTH - ellipsis.chars().count();
  let (level_color, message_color) = match record.level() {
    Level::Error => (RED, RED),
    Level::Warn => (YELLOW, YELLOW),
    Level::Info => (GREEN, ""),
    Level::Debug => (BLUE, DIM),
    Level::Trace => (MAGENTA, DIM),
  };

  out.finish(format_args!(
    "{DIM}{time}{RESET} {BOLD}{level_color}{level:<5}{RESET} {source_color}{ellipsis}{source:<source_width$}{RESET} {message_color}{message}{RESET}{DIM}{fields}{RESET}",
    time = chrono::Local::now().format("%H:%M:%S%.3f"),
    level = record.level(),
    fields = fields(record),
  ));
}

/// Short source label: Rust module path without the crate prefix, or
/// `web:<module>` for webview logs (instead of the full JS stack location).
fn source<'a>(record: &Record<'a>) -> (Cow<'a, str>, &'static str) {
  let target = record.target();
  if target.starts_with(WEBVIEW_TARGET) {
    let module = match record.key_values().get(Key::from_str(MODULE_KEY)) {
      Some(module) => Cow::Owned(format!("web:{module}")),
      None => Cow::Borrowed("web"),
    };
    return (module, MAGENTA);
  }
  let target = target.strip_prefix(CRATE_PREFIX).unwrap_or(target);
  (Cow::Borrowed(target), CYAN)
}

/// Keeps the last `width - 1` chars behind an ellipsis when `value` is too long.
fn truncate_start(value: &str, width: usize) -> (&'static str, &str) {
  match value.char_indices().nth_back(width - 1) {
    Some(_) => {
      let start = value
        .char_indices()
        .nth_back(width - 2)
        .map_or(0, |(i, _)| i);
      ("…", &value[start..])
    }
    None => ("", value),
  }
}

fn fields(record: &Record) -> String {
  let mut writer = FieldWriter {
    web: record.target().starts_with(WEBVIEW_TARGET),
    output: String::new(),
  };
  if writer.web || record.target() == "desktop_lib" || record.target().starts_with(CRATE_PREFIX) {
    let _ = record.key_values().visit(&mut writer);
  }
  writer.output
}

struct FieldWriter {
  web: bool,
  output: String,
}

impl<'kvs> VisitSource<'kvs> for FieldWriter {
  fn visit_pair(&mut self, key: Key<'kvs>, value: Value<'kvs>) -> Result<(), log::kv::Error> {
    if !self.web || !matches!(key.as_str(), MODULE_KEY | "error") {
      let _ = write!(self.output, " {key}={value}");
    }
    Ok(())
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use tauri_plugin_log::fern;

  #[test]
  fn file_log_retains_context_without_repeating_the_error_or_transport_location() {
    let (sender, receiver) = std::sync::mpsc::channel();
    let (_, logger) = fern::Dispatch::new()
      .format(passthrough)
      .chain(fern::Dispatch::new().format(plain).chain(sender))
      .into_log();
    logger.log(
      &Record::builder()
        .target("webview::BlankTransport.shipToLogger@localhost/logger.ts")
        .level(Level::Error)
        .args(format_args!("Download failed: timed out"))
        .key_values(&[
          ("module", "downloads"),
          ("modId", "123"),
          ("error", "timed out"),
        ])
        .build(),
    );
    let line = receiver.try_recv().unwrap();
    assert!(line.contains("[web:downloads]"));
    assert!(line.contains("modId=123"));
    assert_eq!(line.matches("timed out").count(), 1);
    assert!(!line.contains("BlankTransport"));
    assert!(!line.contains('\x1b'));
  }
}
