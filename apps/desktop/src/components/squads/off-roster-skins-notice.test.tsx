import { beforeAll, describe, expect, it, mock } from "bun:test";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { ModCategory } from "@/lib/constants";
import type { LoadoutSourceMod } from "@/lib/squads/build-loadout";
import type { MainPriorities } from "@/lib/squads/main-priorities";
import en from "@/locales/en.json";
import { ModStatus } from "@/types/mods";

type NoticeState = {
  shareSkins: boolean;
  mainHeroes: string[];
  mainPriorities: MainPriorities;
  setMainHeroes: (
    heroes: readonly string[],
    priorities?: MainPriorities,
  ) => void;
  dismissedOffRosterHeroes: string[];
  dismissOffRosterHeroes: (heroes: readonly string[]) => void;
  mods: LoadoutSourceMod[];
};

const setMainHeroes = mock<NoticeState["setMainHeroes"]>(() => undefined);
const dismissOffRosterHeroes = mock<NoticeState["dismissOffRosterHeroes"]>(
  () => undefined,
);
let state: NoticeState;

type Click = { label: string; disabled: boolean; onClick: () => void };
const clicks: Click[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (value: NoticeState) => T): T =>
    select(state),
}));
mock.module("@/lib/squads/use-publish-loadout", () => ({
  loadoutInput: (value: NoticeState) => ({
    mods: value.mods,
    friendPlacedModIds: new Set(),
    displacedMods: [],
    mainHeroes: value.mainHeroes,
  }),
}));
mock.module("@/components/heroes/hero-icon", () => ({ HeroIcon: () => null }));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({
    children,
    disabled = false,
    onClick,
  }: {
    children: ReactNode;
    disabled?: boolean;
    onClick: () => void;
  }) => {
    clicks.push({ label: String(children), disabled, onClick });
    return <button type='button'>{children}</button>;
  },
}));

const { OffRosterSkinsNotice } = await import("./off-roster-skins-notice");

const skin = (remoteId: string, hero: string): LoadoutSourceMod => ({
  remoteId,
  name: hero,
  hero: null,
  category: ModCategory.SKINS,
  status: ModStatus.Installed,
  detectedHero: null,
  heroOverride: hero,
  isAudio: false,
});

const stateWith = (overrides: Partial<NoticeState>): NoticeState => ({
  shareSkins: true,
  mainHeroes: ["Wraith"],
  mainPriorities: { Wraith: "top" },
  setMainHeroes,
  dismissedOffRosterHeroes: [],
  dismissOffRosterHeroes,
  mods: [skin("100", "Haze"), skin("200", "Wraith")],
  ...overrides,
});

let i18n: I18n;
beforeAll(async () => {
  i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

const render = (next: NoticeState) => {
  state = next;
  clicks.length = 0;
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <OffRosterSkinsNotice />
    </I18nextProvider>,
  );
};

const click = (label: string) => {
  const button = clicks.find((entry) => entry.label === label);
  if (!button) throw new Error(`No ${label} button`);
  return button;
};

const { addToRoster, dismiss, rosterFull, title_one } =
  en.squads.sharing.offRoster;

describe("off-roster skins notice", () => {
  it("names the shared hero left out and adds it to the roster, keeping the others' tiers", () => {
    const html = render(stateWith({}));
    expect(html).toContain(title_one);
    expect(html).toContain("Haze");

    click(addToRoster).onClick();
    expect(setMainHeroes).toHaveBeenCalledWith(["Wraith", "Haze"], {
      Wraith: "top",
    });
  });

  it("cannot add to a full roster and says so", () => {
    const html = render(
      stateWith({
        mainHeroes: Array.from(
          { length: MAX_MAIN_HEROES },
          (_, index) => `Hero ${index}`,
        ),
        mainPriorities: {},
      }),
    );
    expect(click(addToRoster).disabled).toBe(true);
    expect(html).toContain(rosterFull);
  });

  it("stays hidden once dismissed until another hero is left out", () => {
    render(stateWith({}));
    click(dismiss).onClick();
    expect(dismissOffRosterHeroes).toHaveBeenCalledWith(["Haze"]);

    expect(render(stateWith({ dismissedOffRosterHeroes: ["Haze"] }))).toBe("");
    expect(
      render(
        stateWith({
          dismissedOffRosterHeroes: ["Haze"],
          mods: [skin("100", "Haze"), skin("300", "Seven")],
        }),
      ),
    ).toContain("Seven");
  });

  it("says nothing while the user shares no skins or has no roster", () => {
    expect(render(stateWith({ shareSkins: false }))).toBe("");
    expect(render(stateWith({ mainHeroes: [], mainPriorities: {} }))).toBe("");
  });
});
