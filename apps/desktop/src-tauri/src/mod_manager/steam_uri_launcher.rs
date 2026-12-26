use std::collections::VecDeque;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, ChildStderr, Command};
use tokio::task::JoinHandle;

use crate::errors::Error;

#[cfg(target_os = "linux")]
const PORTAL_TIMEOUT: Duration = Duration::from_secs(15);
const CAPTURED_STDERR_LINES: usize = 20;

enum CompletionPolicy {
  Observe,
  // Only constructed by the Linux portal path and tests.
  #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
  Timeout(Duration),
}

/// What to ask Steam for.
#[derive(Clone, Copy)]
pub(crate) enum SteamAction<'a> {
  OpenUri(&'a str),
  LaunchGame {
    app_id: u32,
    launch_options: &'a str,
  },
}

impl SteamAction<'_> {
  /// The arguments for a Steam executable. Steam makes the player confirm
  /// launch options that arrive in a `steam://run` link, but not these.
  pub(crate) fn steam_args(self) -> Vec<String> {
    match self {
      Self::OpenUri(uri) => vec![uri.to_string()],
      Self::LaunchGame {
        app_id,
        launch_options,
      } => ["-applaunch".to_string(), app_id.to_string()]
        .into_iter()
        .chain(split_launch_options(launch_options))
        .collect(),
    }
  }

  /// The link for launchers that can't pass arguments to Steam.
  pub(crate) fn uri(self) -> String {
    match self {
      Self::OpenUri(uri) => uri.to_string(),
      Self::LaunchGame {
        app_id,
        launch_options,
      } => format!("steam://run/{app_id}//{launch_options}"),
    }
  }
}

/// Splits on whitespace outside double quotes. Backslashes and single quotes
/// stay literal, since server passwords and Windows paths can contain them.
fn split_launch_options(options: &str) -> Vec<String> {
  let mut args = Vec::new();
  let mut current: Option<String> = None;
  let mut quoted = false;
  for character in options.chars() {
    match character {
      '"' => {
        quoted = !quoted;
        current.get_or_insert_default();
      }
      _ if character.is_whitespace() && !quoted => args.extend(current.take()),
      _ => current.get_or_insert_default().push(character),
    }
  }
  args.extend(current);
  args
}

pub(crate) struct SteamUriLaunchRequest {
  program: PathBuf,
  launcher_args: Vec<OsString>,
  steam_args: Vec<String>,
  completion: CompletionPolicy,
}

#[derive(Debug)]
pub(crate) struct SteamUriLaunchMonitor {
  task: JoinHandle<Result<(), Error>>,
  recorded: bool,
}

impl SteamUriLaunchRequest {
  pub(crate) fn direct(program: PathBuf, steam_args: Vec<String>) -> Self {
    Self {
      program,
      launcher_args: Vec::new(),
      steam_args,
      completion: CompletionPolicy::Observe,
    }
  }

  /// Hand the arguments to a launcher that needs its own first, such as
  /// `flatpak run com.valvesoftware.Steam`.
  #[cfg(any(target_os = "linux", target_os = "macos"))]
  pub(crate) fn wrapped(
    program: PathBuf,
    launcher_args: Vec<OsString>,
    steam_args: Vec<String>,
  ) -> Self {
    Self {
      program,
      launcher_args,
      steam_args,
      completion: CompletionPolicy::Observe,
    }
  }

  #[cfg(target_os = "linux")]
  pub(crate) fn portal(program: PathBuf, uri: String) -> Self {
    Self {
      program,
      launcher_args: Vec::new(),
      steam_args: vec![uri],
      completion: CompletionPolicy::Timeout(PORTAL_TIMEOUT),
    }
  }

  pub(crate) fn spawn(self) -> Result<SteamUriLaunchMonitor, Error> {
    let steam_command = self.steam_args.join(" ");
    if crate::runtime_environment::records_game_launches() {
      crate::runtime_environment::record_game_launch(
        &self.program,
        &redacted_steam_command(&steam_command),
      )
      .map_err(|error| {
        Error::GameLaunchFailed(format!("failed to record E2E game launch: {error}"))
      })?;
      return Ok(SteamUriLaunchMonitor {
        task: tokio::spawn(async { Ok(()) }),
        recorded: true,
      });
    }

    let mut child = Command::new(&self.program)
      .args(&self.launcher_args)
      .args(&self.steam_args)
      .stdout(Stdio::null())
      .stderr(Stdio::piped())
      .spawn()
      .map_err(|error| {
        Error::GameLaunchFailed(format!(
          "failed to spawn {}: {error}",
          self.program.display()
        ))
      })?;

    let stderr = child.stderr.take().ok_or_else(|| {
      Error::GameLaunchFailed(format!(
        "failed to capture stderr from {}",
        self.program.display()
      ))
    })?;

    let task = tokio::spawn(async move {
      let outcome = monitor_child(
        &mut child,
        stderr,
        &self.program,
        &steam_command,
        self.completion,
      )
      .await;
      if let Err(error) = &outcome {
        log::error!("Steam launch failed: {error}");
      }
      outcome
    });

    Ok(SteamUriLaunchMonitor {
      task,
      recorded: false,
    })
  }

  #[cfg(all(test, target_os = "linux"))]
  pub(crate) fn steam_args(&self) -> &[String] {
    &self.steam_args
  }

  #[cfg(all(test, target_os = "linux"))]
  pub(crate) fn program(&self) -> &Path {
    &self.program
  }

  #[cfg(all(test, target_os = "linux"))]
  pub(crate) fn launcher_args(&self) -> &[OsString] {
    &self.launcher_args
  }

  #[cfg(all(test, target_os = "linux"))]
  pub(crate) fn uses_portal_timeout(&self) -> bool {
    matches!(self.completion, CompletionPolicy::Timeout(_))
  }
}

impl SteamUriLaunchMonitor {
  pub(crate) fn was_recorded(&self) -> bool {
    self.recorded
  }

  pub(crate) async fn wait(self) -> Result<(), Error> {
    self.task.await.map_err(|error| {
      Error::BackgroundTaskFailed(format!("Steam launcher task failed: {error}"))
    })?
  }
}

async fn monitor_child(
  child: &mut Child,
  stderr: ChildStderr,
  program: &Path,
  steam_command: &str,
  completion: CompletionPolicy,
) -> Result<(), Error> {
  let program_display = program.display().to_string();
  let wait_for_exit = async {
    match completion {
      CompletionPolicy::Observe => child.wait().await.map_err(|error| {
        Error::GameLaunchFailed(format!("failed to wait for {program_display}: {error}"))
      }),
      CompletionPolicy::Timeout(timeout) => wait_with_timeout(child, program, timeout).await,
    }
  };
  let (status, stderr) = tokio::try_join!(
    wait_for_exit,
    read_stderr(stderr, &program_display, steam_command)
  )?;

  if status.success() {
    return Ok(());
  }

  Err(Error::GameLaunchFailed(unsuccessful_exit_message(
    program, status, &stderr,
  )))
}

async fn wait_with_timeout(
  child: &mut Child,
  program: &Path,
  timeout: Duration,
) -> Result<ExitStatus, Error> {
  match tokio::time::timeout(timeout, child.wait()).await {
    Ok(result) => result.map_err(|error| {
      Error::GameLaunchFailed(format!(
        "failed to wait for {} while handling the Steam request: {error}",
        program.display()
      ))
    }),
    Err(_) => {
      if let Err(error) = child.kill().await {
        log::warn!(
          "Failed to stop timed-out URI launcher {}: {error}",
          program.display()
        );
      }
      let _ = child.wait().await;
      Err(Error::GameLaunchFailed(format!(
        "{} did not finish handling the Steam request within {} seconds",
        program.display(),
        timeout.as_secs()
      )))
    }
  }
}

async fn read_stderr(
  stderr: ChildStderr,
  program: &str,
  steam_command: &str,
) -> Result<String, Error> {
  let mut lines = BufReader::new(stderr).lines();
  let mut captured = VecDeque::with_capacity(CAPTURED_STDERR_LINES);

  while let Some(line) = lines.next_line().await.map_err(|error| {
    Error::GameLaunchFailed(format!("failed to read output from {program}: {error}"))
  })? {
    let line = redact_launcher_output(&line, steam_command);
    log::debug!("[{program}] {line}");
    if captured.len() == CAPTURED_STDERR_LINES {
      captured.pop_front();
    }
    captured.push_back(line);
  }

  Ok(captured.into_iter().collect::<Vec<_>>().join("\n"))
}

fn unsuccessful_exit_message(program: &Path, status: ExitStatus, stderr: &str) -> String {
  if stderr.is_empty() {
    format!(
      "{} exited unsuccessfully while handling the Steam request: {status}",
      program.display()
    )
  } else {
    format!(
      "{} exited unsuccessfully while handling the Steam request ({status}): {stderr}",
      program.display()
    )
  }
}

fn redact_launcher_output(line: &str, steam_command: &str) -> String {
  redact_password_args(&line.replace(steam_command, &redacted_steam_command(steam_command)))
}

pub(crate) fn redacted_steam_command(command: &str) -> String {
  let without_connect_password = match command.strip_prefix("steam://connect/") {
    Some(rest) => {
      let addr = rest.split('/').next().unwrap_or(rest);
      format!("steam://connect/{addr}")
    }
    None => command.to_string(),
  };

  redact_password_args(&without_connect_password)
}

fn redact_password_args(value: &str) -> String {
  let mut parts = value.split(' ').peekable();
  let mut out = Vec::new();
  while let Some(part) = parts.next() {
    out.push(part.to_string());
    if part.eq_ignore_ascii_case("+password") && parts.peek().is_some() {
      parts.next();
      out.push("<redacted>".to_string());
    }
  }
  out.join(" ")
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn game_launches_pass_each_launch_option_to_steam() {
    for (launch_options, expected) in [
      ("", vec![]),
      ("-novid  -condebug ", vec!["-novid", "-condebug"]),
      (
        r#"+name "a b" -path="C:\My Games" """#,
        vec!["+name", "a b", r"-path=C:\My Games", ""],
      ),
      (
        r"+connect [90071992547409] +password pa\ss#1",
        vec!["+connect", "[90071992547409]", "+password", r"pa\ss#1"],
      ),
    ] {
      let action = SteamAction::LaunchGame {
        app_id: 1422450,
        launch_options,
      };
      assert_eq!(
        action.steam_args(),
        [vec!["-applaunch", "1422450"], expected].concat()
      );
    }
  }

  #[test]
  fn redacts_connect_and_launch_passwords() {
    assert_eq!(
      redacted_steam_command("steam://connect/203.0.113.10:27015/hunter2"),
      "steam://connect/203.0.113.10:27015"
    );
    assert_eq!(
      redacted_steam_command(
        "steam://run/1422450//+connect 203.0.113.10:27015 +password hunter2 -condebug"
      ),
      "steam://run/1422450//+connect 203.0.113.10:27015 +password <redacted> -condebug"
    );
    assert_eq!(
      redacted_steam_command("-applaunch 1422450 +password hunter2 -condebug"),
      "-applaunch 1422450 +password <redacted> -condebug"
    );
  }
}

#[cfg(all(test, unix))]
mod process_tests {
  use std::fs;
  use std::os::unix::fs::PermissionsExt;

  use super::*;

  fn fake_launcher(path: &Path, body: &str) -> PathBuf {
    fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    path.to_path_buf()
  }

  // A test thread forking while fake_launcher still holds the script open for writing leaks that
  // fd into the child until it execs, so exec'ing the script can briefly fail with ETXTBSY.
  fn spawn_fake(request: impl Fn() -> SteamUriLaunchRequest) -> SteamUriLaunchMonitor {
    for _ in 0..50 {
      match request().spawn() {
        Err(Error::GameLaunchFailed(message)) if message.contains("os error 26") => {
          std::thread::sleep(Duration::from_millis(10));
        }
        result => return result.unwrap(),
      }
    }
    panic!("fake launcher stayed busy");
  }

  #[tokio::test]
  async fn reports_a_missing_program() {
    let temp_dir = tempfile::tempdir().unwrap();
    let request = SteamUriLaunchRequest::direct(
      temp_dir.path().join("missing-launcher"),
      vec!["steam://run/1422450//".to_string()],
    );

    let result = request.spawn();

    assert!(
      matches!(result, Err(Error::GameLaunchFailed(ref message)) if message.contains("failed to spawn")),
      "expected a spawn failure, got {result:?}"
    );
  }

  #[tokio::test]
  async fn reports_an_unsuccessful_exit_to_the_monitor() {
    let temp_dir = tempfile::tempdir().unwrap();
    let launcher = fake_launcher(
      &temp_dir.path().join("fake-steam.sh"),
      "echo 'no handler for Steam URI' >&2\nexit 3",
    );
    let result = spawn_fake(|| {
      SteamUriLaunchRequest::direct(launcher.clone(), vec!["steam://run/1422450//".to_string()])
    })
    .wait()
    .await;

    assert!(
      matches!(result, Err(Error::GameLaunchFailed(ref message)) if message.contains("no handler for Steam URI") && message.contains("exit status: 3")),
      "expected stderr and exit status, got {result:?}"
    );
  }

  #[tokio::test]
  async fn hands_each_argument_to_the_program() {
    let temp_dir = tempfile::tempdir().unwrap();
    let recording_path = temp_dir.path().join("args.txt");
    let launcher = fake_launcher(
      &temp_dir.path().join("fake-steam.sh"),
      &format!("printf '%s\\n' \"$@\" > \"{}\"", recording_path.display()),
    );
    spawn_fake(|| {
      SteamUriLaunchRequest::direct(
        launcher.clone(),
        ["-applaunch", "1422450", "a b"].map(String::from).to_vec(),
      )
    })
    .wait()
    .await
    .unwrap();

    assert_eq!(
      fs::read_to_string(recording_path).unwrap(),
      "-applaunch\n1422450\na b\n"
    );
  }

  #[tokio::test]
  async fn reports_a_portal_timeout() {
    let temp_dir = tempfile::tempdir().unwrap();
    let launcher = fake_launcher(&temp_dir.path().join("fake-xdg-open"), "exec sleep 5");
    let result = spawn_fake(|| SteamUriLaunchRequest {
      program: launcher.clone(),
      launcher_args: Vec::new(),
      steam_args: vec!["steam://run/1422450//".to_string()],
      completion: CompletionPolicy::Timeout(Duration::from_millis(20)),
    })
    .wait()
    .await;

    assert!(
      matches!(result, Err(Error::GameLaunchFailed(ref message)) if message.contains("did not finish")),
      "expected a portal timeout, got {result:?}"
    );
  }
}
