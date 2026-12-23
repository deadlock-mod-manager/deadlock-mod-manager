//! Stops an idle Linux main thread from using a whole core.
//!
//! Chromium leaves a GLib source on the main context that always asks for a
//! zero timeout and never has work, so the loop never sleeps. CEF schedules
//! its work another way, so nothing is lost with the source. Remove this once
//! tauri-runtime-cef ships https://github.com/tauri-apps/tauri/pull/16721.

use std::ffi::{CStr, c_void};

use glib::ffi;
use glib::translate::ToGlibPtr;

/// Must run on the main thread, once CEF is initialized.
pub fn stop() {
  let context = glib::MainContext::default();
  // GLib numbers sources in the order they are attached, so this one marks the end.
  let end = glib::idle_add_once(|| ());
  let mut stopped = 0;
  for id in 1..end.as_raw() {
    // SAFETY: the context owns each source found on it, and only this thread
    // attaches or destroys them while this runs.
    unsafe {
      let source = ffi::g_main_context_find_source_by_id(context.to_glib_none().0, id);
      if source.is_null() || ffi::g_source_get_priority(source) != ffi::G_PRIORITY_DEFAULT_IDLE {
        continue;
      }
      let Some(prepare) = (*(*source).source_funcs).prepare else {
        continue;
      };
      if !belongs_to_cef(prepare as *const c_void) {
        continue;
      }
      let mut timeout_ms = -1;
      if prepare(source, &mut timeout_ms) == ffi::GFALSE && timeout_ms == 0 {
        ffi::g_source_destroy(source);
        stopped += 1;
      }
    }
  }
  end.remove();
  log::debug!("[CEF] Removed {stopped} idle GLib source(s)");
}

fn belongs_to_cef(address: *const c_void) -> bool {
  // SAFETY: `dladdr` only fills in `info`, whose file name lives as long as
  // the library it names.
  unsafe {
    let mut info: libc::Dl_info = std::mem::zeroed();
    libc::dladdr(address, &mut info) != 0
      && !info.dli_fname.is_null()
      && CStr::from_ptr(info.dli_fname)
        .to_string_lossy()
        .contains("libcef")
  }
}
