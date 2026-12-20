import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createReadStream } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { chromeDriverPath, loopbackPort } from "./support/cef";
import { defaultBinaryPath, runE2eWorld } from "./support/supervisor";
import { REPOSITORY_ROOT, WORLDS_ROOT } from "./support/world";
import {
  parseScenarioId,
  selectScenarios,
  scenarios,
} from "./support/scenarios";
import { nativePickerBinary } from "./support/native-picker";

const argumentsList = process.argv.slice(2);
const command = argumentsList[0] ?? "run";

const valueAfter = (flag: string): string | undefined => {
  const index = argumentsList.indexOf(flag);
  return index >= 0 ? argumentsList[index + 1] : undefined;
};

if (argumentsList.includes("--provider"))
  throw new Error(
    "Remove --provider. The E2E harness uses ChromeDriver with CEF.",
  );

const commandExists = (executable: string, argument: string): boolean => {
  if (process.platform === "win32") {
    return (
      spawnSync("where.exe", [executable], {
        stdio: "ignore",
        windowsHide: true,
      }).status === 0
    );
  }
  return (
    spawnSync(executable, [argument], {
      stdio: "ignore",
      windowsHide: true,
    }).status === 0
  );
};

const isInteractiveWindowsSession = (): boolean =>
  process.platform === "win32" &&
  spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "if ([Environment]::UserInteractive) { exit 0 } else { exit 1 }",
    ],
    { stdio: "ignore", windowsHide: true },
  ).status === 0;

const hasLinuxLibrary = (library: string): boolean =>
  (spawnSync("ldconfig", ["-p"], { encoding: "utf8" }).stdout ?? "").includes(
    library,
  );

const canWriteHarnessRoot = async (): Promise<boolean> => {
  let probeDirectory: string | undefined;
  try {
    await mkdir(WORLDS_ROOT, { recursive: true });
    probeDirectory = await mkdtemp(path.join(WORLDS_ROOT, "doctor-"));
    await writeFile(path.join(probeDirectory, "probe"), "ok");
    await rm(probeDirectory, { recursive: true });
    return true;
  } catch {
    if (probeDirectory !== undefined) {
      await rm(probeDirectory, { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
    return false;
  }
};

const binaryContains = async (
  binaryPath: string,
  markerText: string,
): Promise<boolean> => {
  const marker = Buffer.from(markerText);
  let suffix = Buffer.alloc(0);
  for await (const chunk of createReadStream(binaryPath)) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const searchable = Buffer.concat([suffix, bytes]);
    if (searchable.indexOf(marker) >= 0) return true;
    suffix = searchable.subarray(
      Math.max(0, searchable.byteLength - marker.byteLength + 1),
    );
  }
  return false;
};

const doctor = async (): Promise<void> => {
  const binaryPath = valueAfter("--binary") ?? defaultBinaryPath;
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const scenario = parseScenarioId(valueAfter("--case"));
  if (scenarios[scenario].nativeInput && process.platform === "linux") {
    checks.push({
      name: "native input helper",
      ok: commandExists("xdotool", "--version"),
      detail: "Linux native input requires xdotool and an isolated X11 display",
    });
  } else if (scenarios[scenario].nativeInput) {
    let pickerExists = true;
    try {
      await access(nativePickerBinary);
    } catch {
      pickerExists = false;
    }
    checks.push({
      name: "native input helper",
      ok: pickerExists,
      detail: pickerExists
        ? nativePickerBinary
        : "run pnpm e2e:build:picker (.NET 10 SDK required)",
    });
  }
  if (process.platform === "win32") {
    checks.push({
      name: "interactive session",
      ok: isInteractiveWindowsSession(),
      detail:
        "desktop WebView automation requires an interactive Windows session",
    });
  } else if (process.platform === "linux") {
    const display = process.env.DISPLAY;
    checks.push({
      name: "display",
      ok: display !== undefined && display.length > 0,
      detail: display || "set DISPLAY for X11 or XWayland, or use xvfb-run",
    });
    const hasGtk = hasLinuxLibrary("libgtk-4.so.1");
    checks.push({
      name: "GTK 4",
      ok: hasGtk,
      detail: hasGtk ? "libgtk-4.so.1 found" : "GTK 4 runtime is missing",
    });
  } else {
    checks.push({
      name: "platform",
      ok: false,
      detail: `The CEF harness supports Windows and Linux. Current platform: ${process.platform}`,
    });
  }
  const harnessRootWritable = await canWriteHarnessRoot();
  checks.push({
    name: "harness root",
    ok: harnessRootWritable,
    detail: `${WORLDS_ROOT} write/delete access`,
  });
  const loopbackAvailable = await loopbackPort().catch(() => undefined);
  checks.push({
    name: "loopback bind",
    ok: loopbackAvailable !== undefined,
    detail: "ephemeral TCP listener on 127.0.0.1",
  });
  if (process.platform === "win32")
    checks.push({
      name: "process-tree cleanup",
      ok: commandExists("taskkill.exe", "/?"),
      detail: "taskkill.exe on PATH",
    });
  const lock = await readFile(path.join(REPOSITORY_ROOT, "Cargo.lock"), "utf8");
  const cefMajor = lock.match(/^name = "cef"\r?\nversion = "(\d+)\./m)?.[1];
  const driver = spawnSync(chromeDriverPath(), ["--version"], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 5000,
  });
  const version = driver.stdout?.trim();
  const compatible =
    driver.status === 0 &&
    cefMajor !== undefined &&
    version?.startsWith(`ChromeDriver ${cefMajor}.`);
  checks.push({
    name: "ChromeDriver",
    ok: compatible,
    detail: compatible
      ? version
      : `Install ChromeDriver ${cefMajor} on PATH or set DMM_E2E_CHROMEDRIVER. Found ${version || driver.error?.message || "no version"}`,
  });
  checks.push({
    name: "pnpm",
    ok: commandExists("pnpm", "--version"),
    detail: "pnpm on PATH",
  });
  let binaryExists = true;
  try {
    await access(binaryPath);
  } catch {
    binaryExists = false;
  }
  // Runners that receive a prebuilt binary do not need a Rust toolchain.
  if (!binaryExists)
    checks.push({
      name: "cargo",
      ok: commandExists("cargo", "--version"),
      detail: "cargo on PATH",
    });
  checks.push({
    name: "E2E binary",
    ok: binaryExists,
    detail: binaryExists
      ? binaryPath
      : `${binaryPath} missing; run pnpm e2e:build`,
  });
  if (binaryExists) {
    const hasHarnessMarker =
      (await binaryContains(
        binaryPath,
        "e2e-harness builds require an E2E configuration",
      )) && (await binaryContains(binaryPath, "DMM_E2E_CDP_PORT"));
    checks.push({
      name: "E2E binary feature",
      ok: hasHarnessMarker,
      detail: hasHarnessMarker
        ? "binary contains the E2E harness and CDP markers"
        : "expected a CEF harness build. Run pnpm e2e:build",
    });
  }
  for (const check of checks) {
    console.log(`${check.ok ? "PASS" : "FAIL"} ${check.name}: ${check.detail}`);
  }
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
};

const run = async (): Promise<void> => {
  if (valueAfter("--suite") && valueAfter("--case"))
    throw new Error("Choose --suite or --case, not both");
  const ids = valueAfter("--suite")
    ? selectScenarios(valueAfter("--suite") ?? "all")
    : [parseScenarioId(valueAfter("--case"))];
  const nativeCases = ids.filter((id) => scenarios[id].nativeInput);
  if (nativeCases.length > 0 && !argumentsList.includes("--allow-native-input"))
    throw new Error(
      `Selected scenarios require --allow-native-input: ${nativeCases.join(", ")}`,
    );
  const summary = [];
  const reportPath = valueAfter("--report");
  if (reportPath)
    await mkdir(path.dirname(path.resolve(reportPath)), { recursive: true });
  for (const caseId of ids) {
    const result = await runE2eWorld({
      runId: `local-${Date.now()}`,
      caseId,
      attempt: 1,
      binaryPath: valueAfter("--binary"),
      retainPassedWorld: argumentsList.includes("--keep"),
      allowNativeInput: argumentsList.includes("--allow-native-input"),
    });
    console.log(
      `${result.passed ? "PASS" : "FAIL"} in ${(result.elapsedMs / 1000).toFixed(1)}s`,
    );
    if (!result.passed) {
      console.log(`Retained failure world: ${result.worldDirectory}`);
      for (const request of result.unexpectedRequests)
        console.log(`Unexpected request (no fixture route): ${request}`);
      process.exitCode = 1;
    } else if (argumentsList.includes("--keep")) {
      console.log(`Retained requested world: ${result.worldDirectory}`);
    }
    summary.push({ caseId, ...result });
    if (reportPath)
      await writeFile(reportPath, JSON.stringify(summary, null, 2));
  }
  console.table(
    summary.map(({ caseId, passed, elapsedMs, worldDirectory }) => ({
      caseId,
      passed,
      elapsedMs,
      worldDirectory,
    })),
  );
};

const qualify = async (): Promise<void> => {
  const runId = `qualification-cef-${Date.now()}`;
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const result = await runE2eWorld({
      runId,
      caseId: parseScenarioId(valueAfter("--case")),
      attempt,
      allowNativeInput: argumentsList.includes("--allow-native-input"),
      binaryPath: valueAfter("--binary"),
    });
    if (!result.passed) {
      console.error(
        `Qualification stopped at fresh run ${attempt}; retained ${result.worldDirectory}`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      `Fresh run ${attempt}/10 passed in ${(result.elapsedMs / 1000).toFixed(1)}s`,
    );
  }
  const timeoutResult = await runE2eWorld({
    runId,
    caseId: "about-smoke",
    attempt: 11,
    binaryPath: valueAfter("--binary"),
    intentionalTimeout: true,
  });
  if (!timeoutResult.passed || !timeoutResult.expectedFailureObserved) {
    console.error(
      `Intentional timeout did not fail as expected; retained ${timeoutResult.worldDirectory}`,
    );
    process.exitCode = 1;
    return;
  }
  console.log("PASS CEF: 10/10 fresh runs and WebDriver timeout reporting");
  console.log(`Retained timeout evidence: ${timeoutResult.worldDirectory}`);
};

if (command === "list")
  console.table(
    selectScenarios(valueAfter("--suite") ?? "all").map((id) => ({
      id,
      family: scenarios[id].family,
      coverage: scenarios[id].coverage,
      phases: scenarios[id].phases.join(", "),
      nativeInput: scenarios[id].nativeInput,
    })),
  );
else if (command === "doctor") await doctor();
else if (command === "run") await run();
else if (command === "qualify") await qualify();
else throw new Error(`Unknown E2E command '${command}'`);
