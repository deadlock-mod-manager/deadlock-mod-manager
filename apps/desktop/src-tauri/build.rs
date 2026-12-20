// apps/desktop/.cargo/config.toml turns on crt-static, but Cargo only reads it
// when run from apps/desktop. rust-analyzer checks from the repo root, so dev
// builds only warn.
fn check_static_msvc_runtime() {
  let target_env = std::env::var("CARGO_CFG_TARGET_ENV");
  let target_features = std::env::var("CARGO_CFG_TARGET_FEATURE").unwrap_or_default();
  if target_env.as_deref() != Ok("msvc") || target_features.split(',').any(|f| f == "crt-static") {
    return;
  }

  let message = "crt-static is off, so the exe would need the Visual C++ Redistributable. \
                 Run cargo from apps/desktop so it reads apps/desktop/.cargo/config.toml, \
                 and keep RUSTFLAGS unset, since it replaces the rustflags there.";
  if std::env::var("PROFILE").as_deref() == Ok("release") {
    println!("cargo::error={message}");
  } else {
    println!("cargo::warning={message}");
  }
}

// cef-dll-sys puts Chromium next to intermediates. Cargo's build.build-dir
// can put them on another drive, separate from the exe in target-dir.
fn stage_cef_runtime() -> Result<(), Box<dyn std::error::Error>> {
  use std::{env, fs, path::Path, process::Command};

  if !matches!(
    env::var("CARGO_CFG_TARGET_OS")?.as_str(),
    "windows" | "linux"
  ) {
    return Ok(());
  }
  let output = Command::new(env::var_os("CARGO").unwrap())
    .args(["metadata", "--no-deps", "--format-version", "1"])
    .output()?;
  if !output.status.success() {
    return Err(String::from_utf8_lossy(&output.stderr).into_owned().into());
  }
  let metadata: serde_json::Value = serde_json::from_slice(&output.stdout)?;
  let target = Path::new(metadata["target_directory"].as_str().unwrap());
  let Some(build) = metadata["build_directory"].as_str().map(Path::new) else {
    return Ok(());
  };
  if build == target {
    return Ok(());
  }
  let out = env::var_os("OUT_DIR").unwrap();
  let profile = Path::new(&out)
    .ancestors()
    .find(|path| path.file_name().is_some_and(|name| name == "build"))
    .and_then(Path::parent)
    .ok_or("missing Cargo profile directory")?;
  let destination = target.join(profile.strip_prefix(build)?);
  let source = env::var_os("DEP_TAURI_RUNTIME_CEF_CEF_DIR").ok_or("missing CEF directory")?;
  for directory in ["", "locales"] {
    let dest = destination.join(directory);
    fs::create_dir_all(&dest)?;
    for file in fs::read_dir(Path::new(&source).join(directory))? {
      let file = file?;
      let source = file.path();
      let metadata = source.metadata()?;
      if !metadata.is_file() {
        continue;
      }
      let target = dest.join(file.file_name());
      let modified = metadata.modified()?;
      // A running app holds its DLLs open. Never truncate a mapped library.
      if target.metadata().is_ok_and(|current| {
        current.len() == metadata.len() && current.modified().ok() == Some(modified)
      }) {
        continue;
      }
      let staged = target.with_added_extension("staging");
      fs::copy(source, &staged)?;
      #[cfg(unix)]
      fs::File::open(&staged)?.set_modified(modified)?;
      fs::rename(staged, target)?;
    }
  }
  Ok(())
}

fn main() {
  check_static_msvc_runtime();

  stage_cef_runtime().expect("failed to stage CEF beside the desktop executable");

  // `TaskDialogIndirect` lives in the side-by-side comctl32 v6, which only a
  // manifest brings in. The app binary has one; `cargo test` binaries do not,
  // so they died at load time with STATUS_ENTRYPOINT_NOT_FOUND. Delay-loading
  // moves the bind to the first call, which tests never make.
  if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
    println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
    println!("cargo:rustc-link-arg=delayimp.lib");
  }

  tauri_build::build()
}
