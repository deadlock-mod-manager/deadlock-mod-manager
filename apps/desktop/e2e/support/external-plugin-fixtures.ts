import { encodeMessage } from "@deadlock-mods/plugin-sdk";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { createArchive } from "./archive-fixtures";
import type { CreatedWorld } from "./world";

// ABI v1 guest with one memory page. alloc(i32) returns 1024, and call(i32,i32)
// returns the 28-byte JSON response stored at offset zero, packed as an i64.
const backend = Buffer.concat([
  Buffer.from(
    "0061736d01000000010c0260017f017f60027f7f017e03030200010503010001" +
      "071903066d656d6f7279020005616c6c6f6300000463616c6c0001" +
      "0a0c0205004180080b0400421c0b0b22010041000b1c",
    "hex",
  ),
  Buffer.from('{"ok":true,"value":"worker"}'),
]);

const ready = encodeMessage({ type: "ready" });
const call = encodeMessage({
  type: "call",
  id: 1,
  command: "probe",
  payloadJson: "{}",
});
const script = `
  window.addEventListener("message", (event) => {
    if (event.source !== parent) return;
    const message = JSON.parse(event.data);
    if (message.type === "context" && !document.body.lang) {
      document.body.lang = message.context.locale;
      parent.postMessage(${JSON.stringify(call)}, "*");
    } else if (message.type === "result" && message.id === 1) {
      document.querySelector("output").textContent = message.ok ? message.value : message.message;
    }
  });
  parent.postMessage(${JSON.stringify(ready)}, "*");
`;

export const prepareExternalPluginWorld = async (
  world: CreatedWorld,
  origin: string,
) => {
  const manifest = {
    schemaVersion: 1,
    sdkVersion: 1,
    id: "example.probe",
    name: "E2E Probe",
    version: "1.0.0",
    ui: "ui/index.html",
    backend: "backend.wasm",
    permissions: { required: [], optional: [] },
  };
  const archive = await createArchive({
    "manifest.json": Buffer.from(JSON.stringify(manifest)),
    "backend.wasm": backend,
    "ui/index.html": Buffer.from(
      `<!doctype html><script type="module" src="app.js"></script>
        <output></output><a href="${origin}/plugin-escape">Leave</a>`,
    ),
    "ui/app.js": Buffer.from(script),
  });
  await writeFile(path.join(world.directory, "probe.dmmplugin"), archive);
};
