//! Writes the stack of an access violation to the scenario's artifacts.
//!
//! Windows Error Reporting writes no dump for a crash during process exit.
use std::ffi::c_void;
use std::fmt::Write;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use windows::Win32::Foundation::{EXCEPTION_ACCESS_VIOLATION, HMODULE};
use windows::Win32::System::Diagnostics::Debug::{
  AddVectoredExceptionHandler, EXCEPTION_CONTINUE_SEARCH, EXCEPTION_POINTERS,
  RtlCaptureStackBackTrace, RtlPcToFileHeader,
};
use windows::Win32::System::LibraryLoader::GetModuleFileNameW;
use windows::Win32::System::Threading::GetCurrentThreadId;

static MAIN_THREAD: OnceLock<u32> = OnceLock::new();
static REPORT_PATH: OnceLock<PathBuf> = OnceLock::new();
static REPORTED: AtomicBool = AtomicBool::new(false);

pub fn install(artifacts: PathBuf) {
  // SAFETY: no preconditions.
  let _ = MAIN_THREAD.set(unsafe { GetCurrentThreadId() });
  let report = artifacts.join(format!("crash-{}.txt", std::process::id()));
  if REPORT_PATH.set(report).is_ok() {
    // SAFETY: `report_crash` has the signature Windows calls and never unwinds.
    unsafe { AddVectoredExceptionHandler(1, Some(report_crash)) };
  }
}

unsafe extern "system" fn report_crash(exception: *mut EXCEPTION_POINTERS) -> i32 {
  // SAFETY: Windows passes a record that outlives this call.
  let record = unsafe { &*(*exception).ExceptionRecord };
  if record.ExceptionCode == EXCEPTION_ACCESS_VIOLATION
    && !REPORTED.swap(true, Ordering::SeqCst)
    && let Some(path) = REPORT_PATH.get()
  {
    let mut report = format!(
      "Access violation at {}\nOperation {} on {:#x}, thread {}, main thread {}\n",
      describe(record.ExceptionAddress),
      record.ExceptionInformation[0],
      record.ExceptionInformation[1],
      // SAFETY: no preconditions.
      unsafe { GetCurrentThreadId() },
      MAIN_THREAD.get().copied().unwrap_or_default(),
    );
    let mut frames = [std::ptr::null_mut(); 62];
    // SAFETY: the buffer is valid for its length.
    let count = unsafe { RtlCaptureStackBackTrace(0, &mut frames, None) };
    for frame in &frames[..usize::from(count)] {
      let _ = writeln!(report, "{}", describe(*frame));
    }
    let _ = std::fs::write(path, report);
  }
  EXCEPTION_CONTINUE_SEARCH
}

/// `module+offset`, which the build's symbols turn into a function.
fn describe(address: *mut c_void) -> String {
  let mut base = std::ptr::null_mut();
  let mut name = [0; 260];
  // SAFETY: both calls only read loader data and write to these locals.
  let length = unsafe {
    RtlPcToFileHeader(address, &mut base);
    if base.is_null() {
      return format!("{address:p}");
    }
    GetModuleFileNameW(HMODULE(base), &mut name)
  };
  let path = String::from_utf16_lossy(&name[..length as usize]);
  let module = path.rsplit('\\').next().unwrap_or_default();
  format!("{module}+{:#x}", address as usize - base as usize)
}
