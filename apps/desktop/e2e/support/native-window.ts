import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

const HELPERS = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class NativeWindow {
  delegate bool Visit(IntPtr window, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr state);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern int GetClassName(IntPtr window, StringBuilder name, int length);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr word, IntPtr data);
  public static void Post(uint app, string className, uint message, int word, int data) {
    bool sent = false;
    EnumWindows((window, state) => {
      uint process; GetWindowThreadProcessId(window, out process);
      var name = new StringBuilder(256); GetClassName(window, name, 256);
      if (process == app && name.ToString() == className)
        sent |= PostMessage(window, message, (IntPtr)word, (IntPtr)data);
      return true;
    }, IntPtr.Zero);
    if (!sent) throw new Exception("No " + className + " window in process " + app);
  }
}
"@
`;

const post = async (
  processId: number,
  className: string,
  message: number,
  word: number,
  data: number,
): Promise<void> => {
  await execute(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `${HELPERS}\n[NativeWindow]::Post(${processId}, "${className}", ${message}, ${word}, ${data})`,
    ],
    { windowsHide: true, timeout: 20_000 },
  );
};

const WM_SYSCOMMAND = 0x0112;

/** What clicking the taskbar button of the active window sends. */
export const minimizeFromTaskbar = (processId: number) =>
  post(processId, "Tauri Window", WM_SYSCOMMAND, 0xf020, 0);

export const restoreFromTaskbar = (processId: number) =>
  post(processId, "Tauri Window", WM_SYSCOMMAND, 0xf120, 0);

// The tray-icon crate's callback message, which Windows sends for a click.
const WM_TRAY_ICON = 6002;
const WM_LBUTTONUP = 0x0202;

export const clickTrayIcon = (processId: number) =>
  post(processId, "tray_icon_app", WM_TRAY_ICON, 0, WM_LBUTTONUP);
