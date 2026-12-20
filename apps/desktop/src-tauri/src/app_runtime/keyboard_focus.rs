//! When the window manager focuses a window, on activation or on a click, GTK
//! gives X11 keyboard focus to its own focus proxy, a sibling of the CEF host,
//! so typed keys never reach the browser. CEF's own focus call does not move X11
//! focus, so each time GTK takes it the browser window is focused natively:
//! https://github.com/tauri-apps/tauri/issues/16251

use std::sync::Arc;

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use tauri::Window;
use tauri_runtime_cef::cef::{ImplBrowser, ImplBrowserHost};
use x11rb::{
  CURRENT_TIME,
  connection::Connection,
  protocol::{
    Event,
    xproto::{
      ChangeWindowAttributesAux, ConnectionExt, EventMask, FocusInEvent, InputFocus, NotifyDetail,
      NotifyMode,
    },
  },
  rust_connection::RustConnection,
};

use super::AppRuntime;

pub fn plugin() -> tauri::plugin::TauriPlugin<AppRuntime> {
  tauri::plugin::Builder::<AppRuntime>::new("linux-keyboard-focus")
    .on_window_ready(|window| {
      // `window_handle()` blocks on the event loop, so the watch runs off it.
      let spawned = std::thread::Builder::new()
        .name("keyboard-focus".into())
        .spawn(move || {
          if let Err(error) = watch_focus(&window) {
            log::warn!(
              "[CEF] Stopped keeping keyboard focus on the {} webview: {error}",
              window.label()
            );
          }
        });
      if let Err(error) = spawned {
        log::warn!("[CEF] Could not watch keyboard focus: {error}");
      }
    })
    .build()
}

fn watch_focus(window: &Window<AppRuntime>) -> Result<(), Box<dyn std::error::Error>> {
  let toplevel = match window.window_handle()?.as_raw() {
    RawWindowHandle::Xlib(handle) => u32::try_from(handle.window)?,
    RawWindowHandle::Xcb(handle) => handle.window.get(),
    _ => return Ok(()),
  };
  let (connection, _) = x11rb::connect(None)?;
  let connection = Arc::new(connection);

  let toplevel_events =
    EventMask::FOCUS_CHANGE | EventMask::STRUCTURE_NOTIFY | EventMask::SUBSTRUCTURE_NOTIFY;
  connection.change_window_attributes(
    toplevel,
    &ChangeWindowAttributesAux::new().event_mask(toplevel_events),
  )?;
  let focus_change = ChangeWindowAttributesAux::new().event_mask(EventMask::FOCUS_CHANGE);
  for child in connection.query_tree(toplevel)?.reply()?.children {
    connection.change_window_attributes(child, &focus_change)?;
  }
  connection.flush()?;

  loop {
    match connection.wait_for_event()? {
      Event::FocusIn(event) if takes_focus(&event) => focus_browser(window, &connection),
      Event::CreateNotify(event) if event.parent == toplevel => {
        connection.change_window_attributes(event.window, &focus_change)?;
        connection.flush()?;
      }
      Event::DestroyNotify(event) if event.window == toplevel => return Ok(()),
      _ => {}
    }
  }
}

/// Whether the event's window itself received the focus, rather than one of
/// its ancestors or descendants.
fn takes_focus(event: &FocusInEvent) -> bool {
  matches!(event.mode, NotifyMode::NORMAL | NotifyMode::WHILE_GRABBED)
    && matches!(
      event.detail,
      NotifyDetail::ANCESTOR | NotifyDetail::INFERIOR | NotifyDetail::NONLINEAR
    )
}

fn focus_browser(window: &Window<AppRuntime>, connection: &Arc<RustConnection>) {
  for webview in window.webviews() {
    let connection = connection.clone();
    let focused = webview.with_webview(move |webview| {
      let Some(host) = webview.browser().host() else {
        return;
      };
      host.set_focus(1);
      let Ok(browser) = u32::try_from(host.window_handle()) else {
        return;
      };
      // A window that is not viewable rejects the focus with an error event,
      // which the watch loop ignores.
      let _ = connection.set_input_focus(InputFocus::PARENT, browser, CURRENT_TIME);
      let _ = connection.flush();
    });
    if let Err(error) = focused {
      log::warn!(
        "[CEF] Could not focus the {} webview: {error}",
        webview.label()
      );
    }
  }
}
