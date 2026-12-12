import { expect, test } from "bun:test";
import { crateTests } from "../test-rust.mjs";

test("discovers new crates and uses their committed locks", () => {
  const tests = crateTests(
    new Set([
      "packages/new-crate/Cargo.toml",
      "packages/new-crate/Cargo.lock",
      "packages/library/Cargo.toml",
    ]),
  );
  expect(tests).toEqual([
    { cwd: "packages/new-crate", args: ["test", "--locked"] },
    { cwd: "packages/library", args: ["test"] },
  ]);
});

test("uses the desktop lock for crash dumps and covers both SDK configurations", () => {
  const tests = crateTests(
    new Set([
      "packages/dmp-parser/Cargo.toml",
      "packages/plugin-sdk-rust/Cargo.toml",
      "packages/plugin-sdk-rust/Cargo.lock",
    ]),
  );
  expect(tests).toEqual([
    { cwd: "apps/desktop", args: ["test", "-p", "dmp-parser", "--locked"] },
    { cwd: "packages/plugin-sdk-rust", args: ["test", "--locked"] },
    {
      cwd: "packages/plugin-sdk-rust",
      args: ["test", "--locked", "--features", "bindings"],
    },
  ]);
});
