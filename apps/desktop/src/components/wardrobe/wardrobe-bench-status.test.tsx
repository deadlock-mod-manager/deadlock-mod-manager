import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { PickStatus } from "@/lib/squads/wardrobe";
import en from "@/locales/en.json";

// The pick status module reads the store, which loads the app's plugins.
mock.module("@/lib/store", () => ({ usePersistedStore: () => false }));
const { WardrobeBenchStatus } = await import("./wardrobe-bench-status");

const i18n = createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});

const render = (status: PickStatus | null, waitsForClose = false) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeBenchStatus
        hero='Haze'
        status={status}
        waitsForClose={waitsForClose}
      />
    </I18nextProvider>,
  ).replaceAll("&#x27;", "'");

describe("WardrobeBenchStatus", () => {
  it("says a build the match's map refused did not go in, not that it waits for the close", () => {
    const html = render({ kind: "refused", reason: "tooLarge" }, true);

    expect(html).toContain(en.wardrobe.bench.problem);
    expect(html).not.toContain("until the game closes");
  });

  it("gives the reason of a refused hideout copy, the build being in the match's map", () => {
    const html = render({ kind: "refused", reason: "lowDiskSpace" });

    expect(html).toContain(en.squadStatus.events.hotSwapRefused.lowDiskSpace);
    expect(html).not.toContain(en.wardrobe.bench.problem);
  });

  it("keeps a matchmaking pause, which also holds the build back", () => {
    expect(render({ kind: "paused" })).toContain(en.wardrobe.status.paused);
  });

  it("says nothing more while the build is on its way", () => {
    for (const status of [null, { kind: "ready" } as const]) {
      const html = render(status);

      expect(html).toContain(i18n.t("wardrobe.bench.holds", { hero: "Haze" }));
      expect(html).not.toContain(en.wardrobe.bench.problem);
      expect(html).not.toContain(en.wardrobe.status.ready);
    }
  });
});
