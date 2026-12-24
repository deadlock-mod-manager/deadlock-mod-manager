//! Shows and hides the main window together with its page.
//!
//! On Windows CEF draws the page in a child window and never learns that the
//! window around it was minimized or hidden, so animations, timers and polls
//! would keep running: https://github.com/chromiumembedded/cef/issues/4377.
//! Hiding the page itself pauses them.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::webview::Webview;
use tauri::{Manager, WebviewWindow, Window, WindowEvent};

use crate::app_runtime::{AppHandle, AppRuntime};
use crate::tray;

const LABEL: &str = "main";
const MINIMIZE_SETTLES: Duration = Duration::from_millis(100);

static PAGE_PAUSED: AtomicBool = AtomicBool::new(false);

/// Brings the window to the front from the tray, the taskbar or behind other
/// windows. Returns false when it does not exist. The page goes last: CEF
/// leaves a page paused when it is shown before its window.
pub fn show(app: &AppHandle) -> bool {
  let Some(window) = app.get_webview_window(LABEL) else {
    return false;
  };
  let _ = window.show();
  let _ = window.unminimize();
  pause_page(&window, false);
  let _ = window.set_focus();
  true
}

/// Hides the window. The page goes first: CEF ignores a page hidden after its
/// window.
pub fn hide(window: &WebviewWindow<AppRuntime>) -> bool {
  pause_page(window, true);
  let hidden = window.hide().is_ok();
  if !hidden {
    pause_page(window, false);
  }
  hidden
}

/// Follows minimizing and restoring from the taskbar, which reach the app only
/// as a resize, and other ways back, which reach it as focus. Hiding a page
/// that has the keyboard focus also passes that focus to its window, so focus
/// alone does not mean the window is on screen.
pub fn handle_window_event(window: &Window<AppRuntime>, event: &WindowEvent) {
  if window.label() != LABEL {
    return;
  }
  let resized = matches!(event, WindowEvent::Resized(_));
  let focused = matches!(event, WindowEvent::Focused(true));
  if !resized && !focused {
    return;
  }
  let app = window.app_handle();
  if window.is_minimized().unwrap_or(false) {
    if resized {
      settle_minimized(app.clone());
    }
    return;
  }
  if !window.is_visible().unwrap_or(true) {
    return;
  }
  if let Some(main) = app.get_webview_window(LABEL) {
    pause_page(&main, false);
    if focused {
      focus_page(&main);
    }
  }
}

/// Windows gives the keyboard to the window on return, not to the page in it.
fn focus_page(window: &WebviewWindow<AppRuntime>) {
  if !cfg!(windows) {
    return;
  }
  let page: &Webview<AppRuntime> = window.as_ref();
  if let Err(error) = page.set_focus() {
    log::warn!("Could not focus the page: {error}");
  }
}

/// Minimizing resizes the page after this event, and a resize wakes a hidden
/// page, so it is hidden once that is over.
fn settle_minimized(app: AppHandle) {
  tauri::async_runtime::spawn(async move {
    tokio::time::sleep(MINIMIZE_SETTLES).await;
    let handle = app.clone();
    // On the main thread no restore can slip in between the check and the hide.
    let scheduled = app.run_on_main_thread(move || {
      let Some(window) = handle.get_webview_window(LABEL) else {
        return;
      };
      if !window.is_minimized().unwrap_or(false) {
        return;
      }
      // The resize may have woken a page that was already paused.
      PAGE_PAUSED.store(false, Ordering::Relaxed);
      if tray::minimizes_to_tray() {
        hide(&window);
      } else {
        pause_page(&window, true);
      }
    });
    if let Err(error) = scheduled {
      log::warn!("Could not pause the minimized page: {error}");
    }
  });
}

fn pause_page(window: &WebviewWindow<AppRuntime>, paused: bool) {
  if !cfg!(windows) || PAGE_PAUSED.swap(paused, Ordering::Relaxed) == paused {
    return;
  }
  let page: &Webview<AppRuntime> = window.as_ref();
  let result = if paused { page.hide() } else { page.show() };
  if let Err(error) = result {
    PAGE_PAUSED.store(!paused, Ordering::Relaxed);
    log::warn!("Could not change whether the page is paused to {paused}: {error}");
  }
}
