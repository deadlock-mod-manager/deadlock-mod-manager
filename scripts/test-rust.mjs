import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** @param {Set<string>} files Tracked package manifests and lockfiles. */
export function crateTests(files) {
  const tests = [];
  for (const file of files) {
    if (!file.endsWith("/Cargo.toml")) continue;
    const cwd = file.slice(0, -"/Cargo.toml".length);
    if (cwd === "packages/dmp-parser") {
      // Only the desktop workspace pins the dependencies of dmp-parser.
      tests.push({
        cwd: "apps/desktop",
        args: ["test", "-p", "dmp-parser", "--locked"],
      });
      continue;
    }
    const args = ["test"];
    if (files.has(cwd + "/Cargo.lock")) args.push("--locked");
    tests.push({ cwd, args });
    if (cwd === "packages/plugin-sdk-rust") {
      tests.push({ cwd, args: [...args, "--features", "bindings"] });
    }
  }
  return tests;
}

if (import.meta.main) {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      ":(glob)packages/*/Cargo.toml",
      ":(glob)packages/*/Cargo.lock",
    ],
    { cwd: root, encoding: "utf8" },
  );
  const tests = crateTests(new Set(files.split("\0")));
  const failed = [];
  for (const { cwd, args } of tests) {
    const command = cwd + " > cargo " + args.join(" ");
    process.stdout.write(
      (process.env.GITHUB_ACTIONS ? "::group::" : "") + command + "\n",
    );
    const result = spawnSync("cargo", args, {
      cwd: resolve(root, cwd),
      stdio: "inherit",
    });
    if (process.env.GITHUB_ACTIONS) process.stdout.write("::endgroup::\n");
    if (result.error) throw result.error;
    if (result.status !== 0) failed.push(command);
  }
  if (!tests.length || failed.length) {
    process.stderr.write(
      tests.length
        ? "Failed Rust tests:\n" + failed.join("\n") + "\n"
        : "No package crates found.\n",
    );
    process.exitCode = 1;
  }
}
