import { $ } from "bun";

// Turbo orders the package build before its tests. Direct pnpm runs skip that graph.
if (!process.env.TURBO_HASH) {
  await $`pnpm run build`;
}
