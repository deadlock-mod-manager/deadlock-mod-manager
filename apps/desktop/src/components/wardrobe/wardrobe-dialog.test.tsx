import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

const store = { hotSwapEnabled: true, experimentalFeatures: { squads: false } };
const game = { running: true };
let platform = "windows";
// Zustand renders its initial state on the server, so the open state is faked.
const dialog = {
  open: true,
  opener: null,
  hero: "Graves",
  hide: () => undefined,
};

const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>;

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => platform }));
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
mock.module("./wardrobe-risk-notice", () => ({
  WardrobeRiskNotice: () => <p>risk notice</p>,
}));
mock.module("./wardrobe-board", () => ({
  WardrobeBoard: ({ mode, hero }: { mode: string; hero: string }) => (
    <p>
      board:{mode} {hero}
    </p>
  ),
}));

const { WardrobeDialog } = await import("./wardrobe-dialog");

const i18n = createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});
const subtitle = (mode: string) =>
  i18n.t(`squads.heroes.wardrobe.subtitle.${mode}`);

const render = () =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeDialog />
    </I18nextProvider>,
  );

describe("wardrobe dialog", () => {
  beforeEach(() => {
    platform = "windows";
    store.hotSwapEnabled = true;
    game.running = true;
    dialog.open = true;
  });

  it("picks for the next match while the game runs with the option on", () => {
    const html = render();

    expect(html).toContain(i18n.t("wardrobe.heroTitle", { hero: "Graves" }));
    expect(html).toContain(en.wardrobe.manageSkins);
    expect(html).toContain(subtitle("nextMatch"));
    expect(html).toContain("board:nextMatch Graves");
    expect(html).not.toContain("risk notice");
  });

  it("only shows the skins and explains the option while it is off in game", () => {
    store.hotSwapEnabled = false;
    const html = render();

    expect(html).toContain("risk notice");
    expect(html).toContain(subtitle("view"));
    expect(html).toContain("board:view");
  });

  it("keeps live swaps read-only outside Windows, even with a saved opt-in", () => {
    platform = "linux";
    const html = render();
    expect(html).toContain("board:view");
    expect(html).not.toContain("risk notice");
    expect(html).not.toContain(en.wardrobe.settings);
    game.running = false;
    expect(render()).toContain("board:now");
  });

  it("puts picks on right away with the game closed, option on or off", () => {
    game.running = false;
    for (const enabled of [true, false]) {
      store.hotSwapEnabled = enabled;
      const html = render();

      expect(html).toContain(subtitle("now"));
      expect(html).toContain("board:now");
      expect(html).not.toContain("risk notice");
    }
  });
});
