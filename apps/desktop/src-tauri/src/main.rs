// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[tauri_runtime_cef::cef_entry_point]
fn main() {
  // Privileged helpers must exit before single-instance checks and webview startup.
  if let Some(exit_code) = deadlock_server_picker::helper::run_if_requested() {
    std::process::exit(exit_code);
  }

  // Plugin backends run in this same executable in worker mode, before any
  // app or webview initialisation.
  #[cfg(feature = "plugins")]
  if std::env::args_os().nth(1).as_deref() == Some(dmm_plugin_runtime::WORKER_ARG.as_ref()) {
    std::process::exit(dmm_plugin_runtime::run_worker());
  }

  let _ = fix_path_env::fix();

  desktop_lib::cli::get_cli_args();
  if let Err(error) = desktop_lib::runtime_environment::initialize() {
    eprintln!("[E2E] Refusing to start: {error}");
    std::process::exit(2);
  }
  desktop_lib::runtime_environment::configure_process();

  desktop_lib::run(tauri::generate_context!())
}
