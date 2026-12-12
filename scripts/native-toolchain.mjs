import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

// rustc's host triple identifies the OS, CPU architecture and native ABI.
const rustc = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
const cargo = execFileSync("cargo", ["-V"], { encoding: "utf8" });
const { glibcVersionRuntime } = process.report.getReport().header;
mkdirSync("target", { recursive: true });
writeFileSync(
  "target/native-toolchain.json",
  JSON.stringify({ rustc, cargo, glibcVersionRuntime }),
);
