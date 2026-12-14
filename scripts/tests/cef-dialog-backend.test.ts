import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const desktop = new URL("../../apps/desktop/src-tauri/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, desktop), "utf8");

test("CEF remains available without default features and plugins ship by default", () => {
  const manifest = Bun.TOML.parse(read("Cargo.toml"));
  expect(manifest).toHaveProperty("dependencies.tauri-runtime-cef");
  expect(manifest).not.toHaveProperty(
    "dependencies.tauri-runtime-cef.optional",
    true,
  );
  expect(manifest).toHaveProperty(
    "features.default",
    expect.arrayContaining(["plugins"]),
  );
});

test("Linux packages provide the portal used by the native file picker", () => {
  // RFD's GTK worker can dispatch Chromium callbacks off the UI thread.
  expect(Bun.TOML.parse(read("Cargo.toml"))).toMatchObject({
    dependencies: {
      "tauri-plugin-dialog": {
        "default-features": false,
        features: ["xdg-portal"],
      },
    },
  });
  const { linux } = JSON.parse(read("tauri.conf.json")).bundle;
  for (const format of ["deb", "rpm"]) {
    expect(linux[format].depends).toContain("xdg-desktop-portal");
  }
});
