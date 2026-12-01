import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

const store = { hotSwapEnabled: true, experimentalFeatures: { squads: true } };
const game = { running: true };
// Zustand renders its initial state on the server, so the open state is faked.
const dialog = { open: true, opener: null, hero: null, hide: () => undefined };

const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

mock.module("@deadlock-mods/ui/components/dialog", () => ({
  Dialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div role='dialog'>{children}</div> : null,
  DialogContent: Plain,
  DialogDescription: Plain,
  DialogHeader: Plain,
  DialogTitle: Plain,
}));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: Plain,
}));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: typeof store) => T): T =>
    select(store),
}));
mock.module("@/lib/wardrobe-dialog", () => ({
  useWardrobeDialog: <T,>(select: (state: typeof dialog) => T): T =>
    select(dialog),
}));
mock.module("@/hooks/use-mod-health", () => ({
  useGameRunning: () => game.running,
}));
mock.module("react-router", () => ({
  useLocation: () => ({ key: "default" }),
  useNavigate: () => () => undefined,
}));
mock.module("./wardrobe-board", () => ({
  WardrobeBoard: ({ mode }: { mode: string }) => <p>board:{mode}</p>,
}));

const { WardrobeDialog } = await import("./wardrobe-dialog");

const render = async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeDialog />
    </I18nextProvider>,
  );
};

describe("wardrobe dialog", () => {
  beforeEach(() => {
    store.hotSwapEnabled = true;
    game.running = true;
    dialog.open = true;
  });

  it("stays closed until opened", async () => {
    dialog.open = false;

    expect(await render()).toBe("");
  });

  it("picks for the next match while the game runs with the option on", async () => {
    const html = await render();

    expect(html).toContain(en.wardrobe.title);
    expect(html).toContain(en.wardrobe.subtitle);
    expect(html).toContain("board:nextMatch");
    expect(html).not.toContain(en.wardrobe.off.title);
  });

  it("only shows the skins and explains the option while it is off in game", async () => {
    store.hotSwapEnabled = false;
    const html = await render();

    expect(html).toContain(en.wardrobe.off.title);
    expect(html).toContain(en.wardrobe.subtitleView);
    expect(html).not.toContain(en.wardrobe.subtitle);
    expect(html).toContain("board:view");
    expect(store.hotSwapEnabled).toBe(false);
  });

  it("puts picks on right away with the game closed, option on or off", async () => {
    game.running = false;
    for (const enabled of [true, false]) {
      store.hotSwapEnabled = enabled;
      const html = await render();

      expect(html).toContain(en.wardrobe.subtitleNow);
      expect(html).toContain("board:now");
      expect(html).not.toContain(en.wardrobe.off.title);
    }
  });
});
