import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import en from "@/locales/en.json";

const store = { hotSwapEnabled: true, experimentalFeatures: { squads: true } };
const game = { running: true };
const clicks = new Map<string, () => void>();

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: typeof store) => T): T =>
    select(store),
}));
mock.module("@/hooks/use-mod-health", () => ({
  useGameRunning: () => game.running,
}));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick: () => void;
  }) => {
    clicks.set(String(children), onClick);
    return <button type='button'>{children}</button>;
  },
}));

const { WardrobeEntry } = await import("./wardrobe-entry");

const render = async (onlyWhenReady = false) => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeEntry onlyWhenReady={onlyWhenReady} />
    </I18nextProvider>,
  );
};

describe("wardrobe entry", () => {
  beforeEach(() => {
    clicks.clear();
    store.hotSwapEnabled = true;
    store.experimentalFeatures.squads = true;
    game.running = true;
    useWardrobeDialog.setState({ open: false, opener: null, hero: null });
  });

  it("opens the pop-up with the game closed even while the option is off", async () => {
    game.running = false;
    store.hotSwapEnabled = false;
    await render();
    clicks.get(en.wardrobe.entry.open)?.();

    expect(useWardrobeDialog.getState().open).toBe(true);
  });

  it("opens the wardrobe while the option is off and the game runs", async () => {
    store.hotSwapEnabled = false;
    await render();
    clicks.get(en.wardrobe.entry.open)?.();

    expect(useWardrobeDialog.getState().open).toBe(true);
  });

  it("stays hidden in the Live tab until it can be used", async () => {
    game.running = false;

    expect(await render(true)).toBe("");
  });

  it("shows in the Live tab with the Squads switch off once the option is on", async () => {
    store.experimentalFeatures.squads = false;

    expect(await render(true)).toContain(en.wardrobe.entry.open);
  });
});
