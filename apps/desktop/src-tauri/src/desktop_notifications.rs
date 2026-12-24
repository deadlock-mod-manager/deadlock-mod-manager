//! System notifications for results that arrive while the user is elsewhere. The
//! frontend decides what is worth sending and when.

use tauri_plugin_notification::{NotificationExt, Result};

use crate::app_runtime::AppHandle;
use crate::main_window;
use crate::runtime_environment::owns_host_integrations;

/// Opens the window when a notification is clicked. Windows only reports clicks
/// while the notification is on screen, not from the notification center.
pub fn init(app: &AppHandle) -> Result<()> {
  let handle = app.clone();
  app.notification().on_action(move |_| {
    main_window::show(&handle);
  })
}

#[tauri::command]
pub fn show_desktop_notification(
  app: AppHandle,
  title: String,
  body: Option<String>,
) -> Result<()> {
  if !owns_host_integrations() {
    return Ok(());
  }
  let mut notification = app.notification().builder().title(title);
  if let Some(body) = body {
    notification = notification.body(body);
  }
  notification.show()
}
