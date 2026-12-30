import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { changedFiles } from "./select-critical-e2e.mjs";

// Rust builds and tests embed files from outside their crates, such as the
// performance catalog, shared schemas and examples/. List only paths that no
// crate reads, so an unknown path runs the tests.
const unreadByRust = [
  /^apps\/(api|auth|bot|docs|lockdex|www)\//,
  /^apps\/desktop\/(src|e2e)\//,
  /^\.(agents|changeset)\//,
  // ci.yml defines the Rust test job itself.
  /^\.github\/workflows\/(?!ci\.yml$)/,
  /^[^/]+\.md$/,
  /^(packages\/[^/]+\/)?package\.nix$/,
  /^packages\/perf-catalog\/sources\.json$/,
];

/** @param {string[]} files */
export function requiresRustTests(files) {
  return files.some((file) => !unreadByRust.some((path) => path.test(file)));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const files = changedFiles(process.env.BASE_SHA, process.env.HEAD_SHA);
  const required = files === null || requiresRustTests(files);
  if (!process.env.GITHUB_OUTPUT) throw new Error("GITHUB_OUTPUT is required");
  appendFileSync(process.env.GITHUB_OUTPUT, `required=${required}\n`);
  console.info(`Rust tests required: ${required}`);
}
