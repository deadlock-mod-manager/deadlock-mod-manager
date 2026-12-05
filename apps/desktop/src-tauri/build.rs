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

fn main() {
  check_static_msvc_runtime();

  if std::env::var_os("CARGO_FEATURE_CEF").is_some()
    && std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux")
  {
    println!("cargo:rustc-link-arg=-Wl,-rpath,$ORIGIN");
  }

  // `TaskDialogIndirect` lives in the side-by-side comctl32 v6, which only a
  // manifest brings in. The app binary has one; `cargo test` binaries do not,
  // so they died at load time with STATUS_ENTRYPOINT_NOT_FOUND. Delay-loading
  // moves the bind to the first call, which tests never make.
  if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
    println!("cargo:rustc-link-arg=/DELAYLOAD:comctl32.dll");
    println!("cargo:rustc-link-arg=delayimp.lib");
  }

  // The MCP bridge plugin only builds against Wry, so CEF builds skip the
  // runtime-specific capabilities under `capabilities/wry/`.
  if std::env::var_os("CARGO_FEATURE_CEF").is_some() {
    println!("cargo:rerun-if-changed=capabilities");
    tauri_build::try_build(
      tauri_build::Attributes::new().capabilities_path_pattern("./capabilities/*.json"),
    )
    .expect("failed to run tauri-build");
  } else {
    tauri_build::build()
  }
}
