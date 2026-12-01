import { describe, expect, it, mock } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import en from "@/locales/en.json";

const noop = () => undefined;
const writes: Record<string, boolean | string> = {};
const sharingCalls: Array<{ squadId: string; sharesSkins: boolean }> = [];
const write = (key: string) => (value: boolean | string) => {
  writes[key] = value;
};
const state = {
  shareSkins: true,
  setShareSkins: write("shareSkins"),
  showWhenInGame: true,
  setShowWhenInGame: write("showWhenInGame"),
  mainHeroes: [],
  mainPriorities: {},
  setMainHeroes: noop,
  receptionDefault: "auto",
  setReceptionDefault: write("receptionDefault"),
  onlyWhenOnline: false,
  setOnlyWhenOnline: write("onlyWhenOnline"),
  allowNsfwFromSquads: false,
  setAllowNsfwFromSquads: write("allowNsfwFromSquads"),
  launchMissingSkins: "ask",
  setLaunchMissingSkins: write("launchMissingSkins"),
  downloadInBackground: true,
  setDownloadInBackground: write("downloadInBackground"),
  hotSwapEnabled: false,
  setHotSwapEnabled: write("hotSwapEnabled"),
  dismissedFriendSkins: {},
  forgetFriendSkinDismissals: noop,
  keepOwnSkinHeroes: [],
  setKeepOwnSkin: noop,
  syncDisplayName: "Me",
};
const idle = { isPending: false, mutate: noop };
let ownProfile: { discoverable: boolean } | undefined = { discoverable: true };
const discoverableCalls: boolean[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (value: typeof state) => T): T =>
    select(state),
}));
mock.module("@/lib/squads/use-squads", () => ({
  useSetSquadSharing: () => ({
    isPending: false,
    mutate: (variables: { squadId: string; sharesSkins: boolean }) =>
      sharingCalls.push(variables),
  }),
  useSquadsSignOut: () => noop,
  useUpdateDisplayName: () => idle,
  useOwnProfile: () => ({ data: ownProfile }),
  useSetDiscoverable: () => ({
    isPending: false,
    mutate: (discoverable: boolean) => discoverableCalls.push(discoverable),
  }),
}));
mock.module("@/lib/squads/hot-swap", () => ({
  useHotSwapStatus: <T,>(select: (value: { status: null }) => T): T =>
    select({ status: null }),
  removeNextMatchSkins: async () => true,
}));
mock.module("@/lib/squads/squads-hud-library", () => ({
  removeSquadsHud: async () => undefined,
}));
mock.module("@/lib/squads/reception", () => ({
  requestReception: async () => undefined,
}));
mock.module("@/lib/squads/use-change-sync-server", () => ({
  useChangeSyncServer: () => idle,
}));
mock.module("@/lib/squads/use-mod-names", () => ({
  useModNames: () => noop,
}));
mock.module("./edit-main-heroes-dialog", () => ({
  EditMainHeroesDialog: () => null,
}));
mock.module("./confirm-squad-action-dialog", () => ({
  ConfirmSquadActionDialog: () => null,
}));
mock.module("./main-hero-roster", () => ({ MainHeroRoster: () => null }));
mock.module("@/components/heroes/hero-icon", () => ({ HeroIcon: () => null }));

type ControlProps = { id?: string; children?: ReactNode };
const passThrough = ({ children }: ControlProps) => <>{children}</>;
const Control = ({ id, children }: ControlProps) => (
  <button id={id} type='button'>
    {children}
  </button>
);
const switches = new Map<string, (checked: boolean) => void>();
const selects = new Map<string, (value: string) => void>();
let renderingSelect: ((value: string) => void) | undefined;
mock.module("@deadlock-mods/ui/components/button", () => ({ Button: Control }));
mock.module("@deadlock-mods/ui/components/switch", () => ({
  Switch: ({
    id,
    onCheckedChange,
  }: ControlProps & { onCheckedChange: (checked: boolean) => void }) => {
    if (id) switches.set(id, onCheckedChange);
    return <Control id={id} />;
  },
}));
mock.module("@deadlock-mods/ui/components/input", () => ({
  Input: ({ id }: ControlProps) => <input id={id} />,
}));
mock.module("@deadlock-mods/ui/components/label", () => ({
  Label: ({ htmlFor, children }: ControlProps & { htmlFor?: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
}));
mock.module("@deadlock-mods/ui/components/collapsible", () => ({
  Collapsible: passThrough,
  CollapsibleContent: passThrough,
  CollapsibleTrigger: passThrough,
}));
mock.module("@deadlock-mods/ui/components/select", () => ({
  Select: ({
    onValueChange,
    children,
  }: ControlProps & { onValueChange: (value: string) => void }) => {
    renderingSelect = onValueChange;
    return <>{children}</>;
  },
  SelectContent: () => null,
  SelectItem: passThrough,
  SelectTrigger: ({ id, children }: ControlProps) => {
    if (id && renderingSelect) selects.set(id, renderingSelect);
    return <Control id={id}>{children}</Control>;
  },
  SelectValue: () => null,
}));

const { AdvancedSharing } = await import("./advanced-sharing");
const { AdvancedReceiving } = await import("./advanced-receiving");
const { AdvancedAccount } = await import("./advanced-account");
const { SquadsAdvanced } = await import("./squads-advanced");
const { ShareSkinsSwitch } = await import("./share-skins-switch");
const { SquadSharingSwitch } = await import("./squad-sharing-switch");

const ORIGIN = "https://sync.example.com";
const ADVANCED_SECTIONS = ["sharing", "receiving", "account"];
const PLACES = {
  header: {
    element: <ShareSkinsSwitch />,
    settings: ['id="toggle-share-skins"'],
  },
  squadCard: {
    element: (
      <SquadSharingSwitch serverOrigin={ORIGIN} sharesSkins squadId='s1' />
    ),
    settings: ['id="share-skins-s1"'],
  },
  sharing: {
    element: <AdvancedSharing steamId='me' />,
    settings: ['id="toggle-show-when-in-game"', 'id="squads-edit-main-heroes"'],
  },
  receiving: {
    element: <AdvancedReceiving />,
    settings: [
      'id="select-squads-reception-default"',
      'id="toggle-squads-only-when-online"',
      'id="toggle-allow-nsfw-from-squads"',
      'id="toggle-squads-download-in-background"',
      'id="toggle-squads-hot-swap"',
      'id="select-squads-launch-missing-skins"',
      en.squads.advanced.refused,
    ],
  },
  account: {
    element: <AdvancedAccount serverOrigin={ORIGIN} signedIn />,
    settings: [
      'id="squads-display-name"',
      'id="toggle-squads-discoverable"',
      'id="squads-sign-out"',
      'id="squads-change-server"',
      "knows about you",
    ],
  },
};

const render = async (element: ReactElement) => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{element}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
};

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("squads advanced sections", () => {
  it("shows the three sections once each", async () => {
    const html = await render(
      <SquadsAdvanced serverOrigin={ORIGIN} steamId='me' />,
    );

    expect(
      ADVANCED_SECTIONS.map((name) =>
        count(html, `id="squads-advanced-${name}"`),
      ),
    ).toEqual([1, 1, 1]);
    expect(count(html, 'id="toggle-share-skins"')).toBe(0);
    expect(count(html, 'id="share-skins-')).toBe(0);
  });

  it("shows every setting exactly once, in its own place", async () => {
    const sections = Object.values(PLACES);
    const rendered = await Promise.all(
      sections.map((section) => render(section.element)),
    );

    const settings = sections.flatMap((section, index) =>
      section.settings.map((setting) => ({ setting, index })),
    );

    expect(
      settings.map(({ setting }) => ({
        setting,
        counts: rendered.map((html) => count(html, setting)),
      })),
    ).toEqual(
      settings.map(({ setting, index }) => ({
        setting,
        counts: sections.map((_, other) => (other === index ? 1 : 0)),
      })),
    );
  });
});

describe("squads page controls", () => {
  const renderControls = () =>
    render(
      <>
        <ShareSkinsSwitch />
        <SquadSharingSwitch serverOrigin={ORIGIN} sharesSkins squadId='s1' />
        <SquadSharingSwitch serverOrigin={ORIGIN} sharesSkins squadId='s2' />
        <AdvancedSharing steamId='me' />
        <AdvancedReceiving />
      </>,
    );
  const reset = () => {
    for (const key of Object.keys(writes)) delete writes[key];
    sharingCalls.length = 0;
  };

  it.each([
    ["toggle-share-skins", false, "shareSkins"],
    ["toggle-show-when-in-game", false, "showWhenInGame"],
    ["toggle-squads-only-when-online", true, "onlyWhenOnline"],
    ["toggle-allow-nsfw-from-squads", true, "allowNsfwFromSquads"],
    ["toggle-squads-download-in-background", false, "downloadInBackground"],
    ["toggle-squads-hot-swap", false, "hotSwapEnabled"],
  ] as const)("%s writes only %s", async (id, checked, key) => {
    await renderControls();
    reset();

    switches.get(id)?.(checked);

    expect({ writes, sharingCalls }).toEqual({
      writes: { [key]: checked },
      sharingCalls: [],
    });
  });

  it("asks before turning on the experimental hot swap", async () => {
    await renderControls();
    reset();

    switches.get("toggle-squads-hot-swap")?.(true);

    expect(writes).toEqual({});
  });

  it.each([
    ["select-squads-reception-default", "ask", "receptionDefault"],
    ["select-squads-launch-missing-skins", "download", "launchMissingSkins"],
  ] as const)("%s writes only %s", async (id, value, key) => {
    await renderControls();
    reset();

    selects.get(id)?.(value);

    expect({ writes, sharingCalls }).toEqual({
      writes: { [key]: value },
      sharingCalls: [],
    });
  });

  it("sends the friends visibility to the server, and hides it from a server that cannot report it", async () => {
    const account = <AdvancedAccount serverOrigin={ORIGIN} signedIn />;
    await render(account);
    switches.get("toggle-squads-discoverable")?.(false);
    expect(discoverableCalls).toEqual([false]);

    ownProfile = undefined;
    const html = await render(account);
    ownProfile = { discoverable: true };
    expect(html).not.toContain('id="toggle-squads-discoverable"');
  });

  it("gives each squad its own switch and label", async () => {
    const html = await renderControls();

    for (const squadId of ["s1", "s2"]) {
      reset();
      switches.get(`share-skins-${squadId}`)?.(false);

      expect({ writes, sharingCalls }).toEqual({
        writes: {},
        sharingCalls: [{ squadId, sharesSkins: false }],
      });
      expect(count(html, `id="share-skins-${squadId}"`)).toBe(1);
      expect(count(html, `for="share-skins-${squadId}"`)).toBeGreaterThan(0);
    }
  });
});
