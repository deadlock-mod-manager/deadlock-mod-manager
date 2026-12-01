import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Loadout } from "@deadlock-mods/shared";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import en from "@/locales/en.json";

type Click = (event: { currentTarget?: HTMLElement }) => void;
const clicks: Click[] = [];

mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({ children, onClick }: { children: ReactNode; onClick: Click }) => {
    clicks.push(onClick);
    return <button type='button'>{children}</button>;
  },
}));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (state: { localMods: [] }) => T): T =>
    select({ localMods: [] }),
}));
mock.module("@/lib/squads/use-mod-names", () => ({
  useModNames: () => () => "A skin",
}));
mock.module("@/components/heroes/hero-icon", () => ({
  HeroIcon: () => null,
}));
mock.module("@/lib/squads/reception", () => ({
  useNeedsFileChoice: <T,>(
    select: (state: { mods: Map<string, never> }) => T,
  ) => select({ mods: new Map<string, never>() }),
}));
mock.module("./choose-shared-variant-button", () => ({
  ChooseSharedVariantButton: () => null,
}));
mock.module("./member-skin-download", () => ({
  MemberSkinDownload: () => null,
}));

const { MemberLoadout } = await import("./member-loadout");

const loadout: Loadout = {
  version: "1",
  heroes: [
    { heroKey: "Haze", mods: [{ remoteId: "1", submissionType: "mod" }] },
  ],
};

const render = async (canChangeSkins: boolean) => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemberLoadout canChangeSkins={canChangeSkins} loadout={loadout} />
    </I18nextProvider>,
  );
};

describe("member loadout", () => {
  beforeEach(() => {
    clicks.length = 0;
    useWardrobeDialog.setState({ open: false, opener: null, hero: null });
  });

  it("opens the wardrobe on the hero whose skin the user changes", async () => {
    const html = await render(true);
    clicks[0]?.({});

    expect(html).toContain(en.squads.member.changeSkin);
    expect(useWardrobeDialog.getState()).toMatchObject({
      open: true,
      hero: "Haze",
    });
  });

  it("offers no change on a friend's row", async () => {
    const html = await render(false);

    expect(html).not.toContain(en.squads.member.changeSkin);
    expect(clicks).toEqual([]);
  });
});
