// Fails when the code loaded before the first page grows past its budget.
// A page or dialog that crosses it is usually imported statically from the
// app shell; load it with `lazy` instead of raising the number.
import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";

const BUDGET_KB = { js: 3_200, css: 350 };

const result = await build({
  root: fileURLToPath(new URL("..", import.meta.url)),
  logLevel: "error",
  build: { write: false },
});
if (!("output" in result)) {
  console.error("Expected one build output");
  process.exit(1);
}

const chunks = new Map<string, Rollup.OutputChunk>();
const cssBytes = new Map<string, number>();
let html = "";
for (const file of result.output) {
  if (file.type === "chunk") chunks.set(file.fileName, file);
  else if (file.fileName.endsWith(".css")) {
    cssBytes.set(file.fileName, Buffer.byteLength(file.source));
  } else if (file.fileName === "index.html") html = file.source.toString();
}

const loaded = new Set<string>();
const styles = new Set<string>();
const visit = (fileName: string): void => {
  const chunk = chunks.get(fileName);
  if (!chunk || loaded.has(fileName)) return;
  loaded.add(fileName);
  for (const style of chunk.viteMetadata?.importedCss ?? []) styles.add(style);
  chunk.imports.forEach(visit);
};
for (const [, fileName = ""] of html.matchAll(/(?:src|href)="\/([^"]+)"/g)) {
  if (fileName.endsWith(".css")) styles.add(fileName);
  else visit(fileName);
}

const js = [...loaded].reduce(
  (total, name) => total + Buffer.byteLength(chunks.get(name)?.code ?? ""),
  0,
);
const css = [...styles].reduce(
  (total, name) => total + (cssBytes.get(name) ?? 0),
  0,
);

let failed = loaded.size === 0;
for (const [kind, bytes, budget] of [
  ["JavaScript", js, BUDGET_KB.js],
  ["CSS", css, BUDGET_KB.css],
] as const) {
  const size = Math.round(bytes / 1000);
  console.log(`Startup ${kind}: ${size} KB of ${budget} KB`);
  if (size > budget) failed = true;
}
if (failed) {
  console.error("Startup code is over budget or could not be measured");
  process.exit(1);
}
