import { expect, test } from "bun:test";
import { requiresRustTests } from "../select-rust-tests.mjs";

test("runs for crates and for the files they embed from elsewhere", () => {
  for (const file of [
    "apps/desktop/src-tauri/src/lib.rs",
    "apps/desktop/.cargo/config.toml",
    "packages/vpk-parser/src-rs/parser.rs",
    "packages/perf-catalog/data/catalog.json",
    "packages/shared/src/schemas/sync-login.schemas.ts",
    "examples/mod-source/catalog.json",
    "Cargo.lock",
    ".github/workflows/ci.yml",
  ]) {
    expect(requiresRustTests(["README.md", file])).toBe(true);
  }
});

test("skips translations, services, docs and Nix hashes", () => {
  expect(
    requiresRustTests([
      "README.md",
      ".changeset/example.md",
      ".github/workflows/nix-test.yml",
      "apps/api/src/index.ts",
      "apps/desktop/src/locales/ko-KR.json",
      "package.nix",
      "packages/vpk-parser/package.nix",
      "packages/perf-catalog/sources.json",
    ]),
  ).toBe(false);
});
