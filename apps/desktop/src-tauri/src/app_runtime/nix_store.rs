//! Nix strips setuid bits from the store, so a Nix build has no `chrome-sandbox`
//! helper, and `SandboxPolicy::Auto` only allows for that in an AppImage.

pub(super) fn sandbox_unavailable() -> bool {
  std::env::current_exe().is_ok_and(|exe| exe.starts_with("/nix/store"))
    // NixOS points this at its setuid wrapper when the helper is enabled.
    && std::env::var_os("CHROME_DEVEL_SANDBOX").is_none_or(|path| path.is_empty())
    && user_namespaces_blocked()
}

/// Under Ubuntu's AppArmor restriction `unshare` succeeds and writing the uid
/// map fails. Only a single-threaded process can enter a user namespace, so the
/// attempt runs in a forked child.
fn user_namespaces_blocked() -> bool {
  let (uid, gid) = unsafe { (libc::getuid(), libc::getgid()) };
  let uid_map = format!("0 {uid} 1");
  let gid_map = format!("0 {gid} 1");

  // SAFETY: the child only calls async-signal-safe functions before `_exit`.
  let pid = unsafe { libc::fork() };
  if pid == 0 {
    let usable = unsafe { libc::unshare(libc::CLONE_NEWUSER) } == 0
      && write_file(c"/proc/self/uid_map", uid_map.as_bytes())
      // An unprivileged gid map needs setgroups denied first.
      && write_file(c"/proc/self/setgroups", b"deny")
      && write_file(c"/proc/self/gid_map", gid_map.as_bytes());
    unsafe { libc::_exit(if usable { 0 } else { 1 }) };
  }
  if pid < 0 {
    return false;
  }

  let mut status = 0;
  loop {
    if unsafe { libc::waitpid(pid, &mut status, 0) } == pid {
      return status != 0;
    }
    if std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted {
      return false;
    }
  }
}

fn write_file(path: &std::ffi::CStr, data: &[u8]) -> bool {
  unsafe {
    let fd = libc::open(path.as_ptr(), libc::O_WRONLY | libc::O_CLOEXEC);
    if fd < 0 {
      return false;
    }
    let written = libc::write(fd, data.as_ptr().cast(), data.len());
    libc::close(fd);
    written == data.len() as isize
  }
}
