//! steam runs `"<app>" --silent %command%`

use std::ffi::{OsStr, OsString};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::process::Command;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::app_runtime::{AppHandle, AppRuntime};
use crate::deep_link::emit_to_main_window;
use crate::errors::Error;
use crate::main_window;

const WRAPPER_FLAG: &str = "--silent";
const REQUEST_FLAG: &str = "--silent-launch=";
const EVENT_REQUESTED: &str = "silent-launch-requested";
const APP_ANSWERS_WITHIN: Duration = Duration::from_secs(60);
const ACCEPT_POLL_INTERVAL: Duration = Duration::from_millis(50);

static REQUESTED: Mutex<Option<u16>> = Mutex::new(None);
static WAITING: Mutex<Option<TcpStream>> = Mutex::new(None);
// arguments of a launch the app itself sent to steam
static SENT_TO_STEAM: Mutex<Option<String>> = Mutex::new(None);

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Answer {
  Launch { args: String },
  Cancel,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn run_wrapper_if_requested() -> Option<i32> {
  let command = wrapped_command(std::env::args_os().skip(1))?;
  let answer = ask_app().unwrap_or_else(|error| {
    eprintln!("[SilentLaunch] Starting the game without the app: {error}");
    Answer::Launch {
      args: String::new(),
    }
  });
  let Answer::Launch { args } = answer else {
    return Some(0);
  };
  let command = with_args(command, &args);
  match Command::new(&command[0]).args(&command[1..]).status() {
    Ok(status) => Some(status.code().unwrap_or(1)),
    Err(error) => {
      eprintln!("[SilentLaunch] Could not start the game: {error}");
      Some(1)
    }
  }
}

fn wrapped_command(args: impl Iterator<Item = OsString>) -> Option<Vec<OsString>> {
  let command: Vec<_> = args.skip_while(|arg| arg != WRAPPER_FLAG).skip(1).collect();
  (!command.is_empty()).then_some(command)
}

fn ask_app() -> std::io::Result<Answer> {
  let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
  listener.set_nonblocking(true)?;
  let port = listener.local_addr()?.port();

  let mut app = Command::new(std::env::current_exe()?);
  app.arg(format!("{REQUEST_FLAG}{port}"));
  #[cfg(target_os = "linux")]
  {
    app.env_remove("LD_PRELOAD");
    if let Some(path) = std::env::var_os("SYSTEM_LD_LIBRARY_PATH") {
      app.env("LD_LIBRARY_PATH", path);
    }
  }
  let mut app = app.spawn()?;

  let deadline = Instant::now() + APP_ANSWERS_WITHIN;
  let mut stream = loop {
    match listener.accept() {
      Ok((stream, _)) => break stream,
      Err(error) if error.kind() != std::io::ErrorKind::WouldBlock => return Err(error),
      Err(_) if Instant::now() >= deadline => return Err(std::io::ErrorKind::TimedOut.into()),
      Err(_) => {}
    }
    //means that a running app took the request
    if let Some(status) = app.try_wait()?
      && !status.success()
    {
      return Err(std::io::Error::other(format!("the app exited: {status}")));
    }
    std::thread::sleep(ACCEPT_POLL_INTERVAL);
  };
  stream.set_nonblocking(false)?;
  let mut answer = String::new();
  stream.read_to_string(&mut answer)?;
  Ok(serde_json::from_str(&answer)?)
}

fn with_args(mut command: Vec<OsString>, args: &str) -> Vec<OsString> {
  let args = split_args(args);
  let present = !args.is_empty() && command.windows(args.len()).any(|window| window == args);
  if !present {
    command.extend(args);
  }
  command
}

fn split_args(args: &str) -> Vec<OsString> {
  let mut split = Vec::new();
  let mut current: Option<String> = None;
  let mut quoted = false;
  for character in args.chars() {
    match character {
      '"' => {
        quoted = !quoted;
        current.get_or_insert_default();
      }
      _ if character.is_whitespace() && !quoted => split.extend(current.take()),
      _ => current.get_or_insert_default().push(character),
    }
  }
  split.extend(current);
  split.into_iter().map(OsString::from).collect()
}

fn requested_port<S: AsRef<OsStr>>(args: impl IntoIterator<Item = S>) -> Option<u16> {
  args.into_iter().find_map(|arg| {
    arg
      .as_ref()
      .to_str()?
      .strip_prefix(REQUEST_FLAG)?
      .parse()
      .ok()
  })
}

pub fn started_silently() -> bool {
  requested_port(std::env::args_os()).is_some()
}

pub fn prepare_startup(context: &mut tauri::Context<AppRuntime>) {
  let Some(port) = requested_port(std::env::args_os()) else {
    return;
  };
  *lock(&REQUESTED) = Some(port);
  for window in &mut context.config_mut().app.windows {
    window.visible = false;
  }
}

pub fn on_second_instance(app: &AppHandle, argv: &[String]) -> bool {
  let Some(port) = requested_port(argv) else {
    return false;
  };
  let sent = lock(&SENT_TO_STEAM).clone();
  if let Some(args) = sent {
    match connect(port) {
      Ok(stream) => {
        send(stream, &Answer::Launch { args });
      }
      Err(error) => log::warn!("Could not reach the process Steam started: {error}"),
    }
    return true;
  }
  *lock(&REQUESTED) = Some(port);
  if let Err(error) = emit_to_main_window(app, EVENT_REQUESTED, ()) {
    log::warn!("Could not announce a launch from Steam: {error}");
  }
  true
}

fn connect(port: u16) -> std::io::Result<TcpStream> {
  TcpStream::connect((Ipv4Addr::LOCALHOST, port))
}

fn send(mut stream: TcpStream, answer: &Answer) -> bool {
  let sent = serde_json::to_vec(answer)
    .map_err(std::io::Error::from)
    .and_then(|bytes| stream.write_all(&bytes));
  if let Err(error) = &sent {
    log::warn!("Could not answer the process Steam started: {error}");
  }
  sent.is_ok()
}

// false when no wrapper waits, so the launch has to go through steam
pub fn start_game(args: &str) -> bool {
  let waiting = lock(&WAITING).take();
  waiting.is_some_and(|stream| {
    send(
      stream,
      &Answer::Launch {
        args: args.to_string(),
      },
    )
  })
}

pub fn cancel() -> bool {
  let waiting = lock(&WAITING).take();
  waiting.is_some_and(|stream| send(stream, &Answer::Cancel))
}

// while held, a wrapper that steam starts belongs to the app's own launch
pub struct SentToSteam;

impl SentToSteam {
  pub fn new(args: &str) -> Self {
    *lock(&SENT_TO_STEAM) = Some(args.to_string());
    Self
  }
}

impl Drop for SentToSteam {
  fn drop(&mut self) {
    *lock(&SENT_TO_STEAM) = None;
  }
}

#[tauri::command]
pub fn take_silent_launch() -> bool {
  let Some(port) = lock(&REQUESTED).take() else {
    return false;
  };
  match connect(port) {
    Ok(stream) => {
      *lock(&WAITING) = Some(stream);
      true
    }
    Err(error) => {
      log::warn!("The process Steam started no longer waits: {error}");
      false
    }
  }
}

#[tauri::command]
pub fn cancel_silent_launch() -> bool {
  cancel()
}

// returns whether the window was hidden before
#[tauri::command]
pub fn reveal_main_window(app: AppHandle) -> bool {
  let hidden = app
    .get_webview_window("main")
    .is_some_and(|window| !window.is_visible().unwrap_or(true));
  main_window::show(&app);
  hidden
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) {
  if let Some(window) = app.get_webview_window("main") {
    main_window::hide(&window);
  }
}

#[tauri::command]
pub fn get_silent_launch_option() -> Result<Option<String>, Error> {
  let executable = std::env::current_exe()?;
  // a nix store path stops working after an update
  if cfg!(target_os = "macos")
    || crate::flatpak::running_in_flatpak()
    || executable.starts_with("/nix/store")
  {
    return Ok(None);
  }
  Ok(Some(format!(
    "\"{}\" {WRAPPER_FLAG} %command%",
    executable.display()
  )))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn os(args: &[&str]) -> Vec<OsString> {
    args.iter().map(OsString::from).collect()
  }

  #[test]
  fn wraps_only_a_command_after_the_flag() {
    let wrapped = |args: &[&str]| wrapped_command(os(args).into_iter());

    assert_eq!(
      wrapped(&[
        "--disable-auto-update",
        "--silent",
        "deadlock.exe",
        "-novid"
      ]),
      Some(os(&["deadlock.exe", "-novid"]))
    );
    assert_eq!(wrapped(&["--silent"]), None);
    assert_eq!(wrapped(&["--silent-launch=4000"]), None);
    assert_eq!(wrapped(&["dlmm://forge/launch"]), None);
  }

  #[test]
  fn adds_arguments_steam_has_not_passed_on() {
    let game = os(&["deadlock.exe", "-novid"]);

    assert_eq!(
      with_args(game.clone(), "-condebug +exec \"my config\""),
      os(&["deadlock.exe", "-novid", "-condebug", "+exec", "my config"])
    );
    assert_eq!(with_args(game.clone(), "-novid"), game);
    assert_eq!(with_args(game.clone(), ""), game);
  }

  #[test]
  fn hands_the_wrapper_one_answer() {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    *lock(&REQUESTED) = requested_port([format!("{REQUEST_FLAG}{port}")]);

    assert!(take_silent_launch());
    assert!(!take_silent_launch());
    assert!(start_game("-condebug"));
    assert!(!cancel());

    let mut answer = String::new();
    let (mut stream, _) = listener.accept().unwrap();
    stream.read_to_string(&mut answer).unwrap();
    assert_eq!(
      serde_json::from_str::<Answer>(&answer).unwrap(),
      Answer::Launch {
        args: "-condebug".into()
      }
    );
  }
}
