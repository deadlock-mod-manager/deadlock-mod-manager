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
const write = (key: string) => (value: boolean | string) => {
  writes[key] = value;
};
const state = {
  shareSkins: true,
  setShareSkins: write("shareSkins"),
  showWhenInGame: true,
  setShowWhenInGame: write("showWhenInGame"),
  mainHeroes: [],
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
  keepOwnSkinHeroes: [],
  memberReception: {},
  syncDisplayName: "Me",
  gamePath: null,
};
const idle = { isPending: false, mutate: noop };
let ownProfile: { discoverable: boolean } | undefined = { discoverable: true };
const discoverableCalls: boolean[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (value: typeof state) => T): T =>
    select(state),
}));
mock.module("@/lib/squads/use-squads", () => ({
  useSquads: () => ({ data: [] }),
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
mock.module("./edit-main-heroes-dialog", () => ({
  EditMainHeroesDialog: () => null,
}));
mock.module("./confirm-squad-action-dialog", () => ({
  ConfirmSquadActionDialog: () => null,
}));
mock.module("./squad-exceptions-dialog", () => ({
  SquadExceptionsDialog: () => null,
}));
mock.module("./change-server-dialog", () => ({
  ChangeServerDialog: () => null,
}));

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
mock.module("@deadlock-mods/ui/components/sheet", () => ({
  Sheet: passThrough,
  SheetClose: passThrough,
  SheetContent: passThrough,
  SheetDescription: passThrough,
  SheetHeader: passThrough,
  SheetTitle: passThrough,
}));
mock.module("@deadlock-mods/ui/components/toggle-group", () => ({
  ToggleGroup: ({
    id,
    onValueChange,
    children,
  }: ControlProps & { onValueChange: (value: string) => void }) => {
    if (id) selects.set(id, onValueChange);
    return <Control id={id}>{children}</Control>;
  },
  ToggleGroupItem: passThrough,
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

const { SquadSettingsSheet } = await import("./squad-settings-sheet");
const { AdvancedAccount } = await import("./advanced-account");

const ORIGIN = "https://sync.example.com";
const SETTINGS = [
  'id="squads-settings-share-skins"',
  'id="squads-edit-main-heroes"',
  'id="toggle-show-when-in-game"',
  'id="toggle-squads-discoverable"',
  'id="select-squads-reception-default"',
  'id="squads-manage-exceptions"',
  'id="toggle-squads-only-when-online"',
  'id="toggle-allow-nsfw-from-squads"',
  'id="toggle-squads-download-in-background"',
  'id="select-squads-launch-missing-skins"',
  'id="toggle-squads-hot-swap"',
  'id="squads-rename"',
  'id="squads-change-server"',
  'id="squads-sign-out"',
];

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

const renderSheet = () =>
  render(
    <SquadSettingsSheet
      onOpenChange={noop}
      open
      serverOrigin={ORIGIN}
      steamId='me'
    />,
  );

const count = (html: string, needle: string) => html.split(needle).length - 1;

const reset = () => {
  for (const key of Object.keys(writes)) delete writes[key];
};

describe("squad settings sheet", () => {
  it("shows every setting exactly once", async () => {
    const html = await renderSheet();

    expect(SETTINGS.map((setting) => count(html, setting))).toEqual(
      SETTINGS.map(() => 1),
    );
  });

  it.each([
    ["squads-settings-share-skins", false, "shareSkins"],
    ["toggle-show-when-in-game", false, "showWhenInGame"],
    ["toggle-squads-only-when-online", true, "onlyWhenOnline"],
    ["toggle-allow-nsfw-from-squads", true, "allowNsfwFromSquads"],
    ["toggle-squads-download-in-background", false, "downloadInBackground"],
    ["toggle-squads-hot-swap", false, "hotSwapEnabled"],
  ] as const)("%s writes only %s", async (id, checked, key) => {
    await renderSheet();
    reset();

    switches.get(id)?.(checked);

    expect(writes).toEqual({ [key]: checked });
  });

  it("asks before turning on the experimental hot swap", async () => {
    await renderSheet();
    reset();

    switches.get("toggle-squads-hot-swap")?.(true);

    expect(writes).toEqual({});
  });

  it.each([
    ["select-squads-reception-default", "ask", "receptionDefault"],
    ["select-squads-launch-missing-skins", "download", "launchMissingSkins"],
  ] as const)("%s writes only %s", async (id, value, key) => {
    await renderSheet();
    reset();

    selects.get(id)?.(value);

    expect(writes).toEqual({ [key]: value });
  });

  it("ignores the empty value a segmented control sends when its choice is clicked again", async () => {
    await renderSheet();
    reset();

    selects.get("select-squads-reception-default")?.("");

    expect(writes).toEqual({});
  });

  it("sends the friends visibility to the server, and hides it from a server that cannot report it", async () => {
    await renderSheet();
    switches.get("toggle-squads-discoverable")?.(false);
    expect(discoverableCalls).toEqual([false]);

    ownProfile = undefined;
    const html = await renderSheet();
    ownProfile = { discoverable: true };
    expect(html).not.toContain('id="toggle-squads-discoverable"');
  });

  it("keeps the server choice but drops account actions while signed out", async () => {
    const html = await render(
      <AdvancedAccount serverOrigin={ORIGIN} signedIn={false} />,
    );

    expect(
      ["squads-rename", "squads-sign-out", "squads-change-server"].map((id) =>
        count(html, `id="${id}"`),
      ),
    ).toEqual([0, 0, 1]);
  });
});
