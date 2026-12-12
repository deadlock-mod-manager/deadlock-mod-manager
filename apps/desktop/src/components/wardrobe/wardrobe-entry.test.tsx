import { beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

const store = { hotSwapEnabled: true, experimentalFeatures: { squads: false } };
const game = { running: true };
let platform = "windows";
const navigate = mock((_to: string) => undefined);
const clicks = new Map<string, () => void>();

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => platform }));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: typeof store) => T): T =>
    select(store),
}));
mock.module("@/hooks/use-mod-health", () => ({
  useGameRunning: () => game.running,
}));
mock.module("react-router", () => ({ useNavigate: () => navigate }));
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

const i18n = createInstance();
await i18n.init({ lng: "cimode" });

const render = (heroName?: string) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeEntry heroName={heroName} />
    </I18nextProvider>,
  );

describe("Live skin actions", () => {
  beforeEach(() => {
    clicks.clear();
    navigate.mockClear();
    store.hotSwapEnabled = true;
    game.running = true;
    platform = "windows";
    useWardrobeDialog.setState({ open: false, opener: null, hero: null });
  });

  it("opens the last hero's quick picker without leaving Live or joining Squads", () => {
    render("MoKrill");
    clicks.get("wardrobe.entry.open")?.();
    expect(useWardrobeDialog.getState()).toMatchObject({
      open: true,
      hero: "Mo & Krill",
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("keeps a hero containing spaces and ampersands selected on the full page", () => {
    render("MoKrill");
    clicks.get("wardrobe.manageSkins")?.();
    const [url] = navigate.mock.calls[0] ?? [];
    expect(url?.split("?")[0]).toBe("/skins");
    expect(new URLSearchParams(url?.split("?")[1]).get("hero")).toBe(
      "Mo & Krill",
    );
    expect(useWardrobeDialog.getState().open).toBe(false);
  });

  it.each([undefined, "unknown hero"])(
    "links straight to Hero Skins when Live cannot identify %s",
    (name) => {
      render(name);
      expect(clicks.has("wardrobe.entry.open")).toBe(false);
      clicks.get("wardrobe.manageSkins")?.();
      expect(navigate).toHaveBeenCalledWith("/skins");
      expect(useWardrobeDialog.getState().open).toBe(false);
    },
  );

  it("stays hidden until Live can offer next-match changes", () => {
    game.running = false;
    expect(render("Graves")).toBe("");
    game.running = true;
    store.hotSwapEnabled = false;
    expect(render("Graves")).toBe("");
    store.hotSwapEnabled = true;
    platform = "linux";
    expect(render("Graves")).toBe("");
  });
});
