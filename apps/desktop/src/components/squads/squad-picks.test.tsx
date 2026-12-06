import { beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import type { Squad, SquadPick } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { ModCategory } from "@/lib/constants";
import en from "@/locales/en.json";
import { SquadsSessionProvider } from "./squads-session-provider";

type CatalogMod = {
  remoteId: string;
  name: string;
  category: string;
  hero: string | null;
  isNSFW: boolean;
  downloadable: boolean;
  thumbnailUrl?: string;
};

type PicksState = {
  allowNsfwFromSquads: boolean;
  nsfwSettings: {
    hideNSFW: boolean;
    rememberPerItemOverrides: boolean;
    blurStrength: number;
    disableBlur: boolean;
  };
  perItemNSFWOverrides: Record<string, boolean>;
  setPerItemNSFWOverride: (remoteId: string, visible: boolean) => void;
  dismissedSquadPicks: Record<string, true>;
  dismissSquadPick: (squadId: string, remoteId: string) => void;
  localMods: { remoteId: string }[];
};

const dismissSquadPick = mock<PicksState["dismissSquadPick"]>(() => undefined);
const removePick = mock((_remoteId: string) => undefined);
const updateNote = mock(
  (
    _input: { remoteId: string; note: string | null },
    _options: { onSuccess: () => void },
  ) => undefined,
);
type NoteInputProps = {
  value: string;
  onKeyDown: (event: {
    key: string;
    nativeEvent: { isComposing: boolean };
    preventDefault: () => void;
  }) => void;
};
let noteInput: NoteInputProps | undefined;
let state: PicksState;
let catalog: Map<string, CatalogMod>;
let gameRunning: boolean;

type Click = { label: string; onClick: () => void };
const clicks: Click[] = [];
const { picks: text } = en.squads;
const installs: { remoteId: string; refuseIfGameRunning?: boolean }[] = [];
const blurred: boolean[] = [];

mock.module("@/components/mod-browsing/nsfw-blur", () => ({
  default: ({ isNSFW, children }: { isNSFW: boolean; children: ReactNode }) => {
    blurred.push(isNSFW);
    return <div>{children}</div>;
  },
}));
mock.module("@/components/heroes/hero-icon", () => ({
  HeroIcon: () => null,
}));

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (value: PicksState) => T): T => select(state),
}));
mock.module("@/hooks/use-mod", () => ({
  useMod: (remoteId: string) => ({
    mod: catalog.get(remoteId),
    isError: !catalog.has(remoteId),
  }),
}));
mock.module("@/hooks/use-mod-health", () => ({
  useGameRunning: () => gameRunning,
}));
mock.module("@/lib/squads/use-squads", () => ({
  useRemoveSquadPick: () => ({ mutate: removePick, isPending: false }),
  useUpdateSquadPickNote: () => ({ mutate: updateNote, isPending: false }),
}));
mock.module("@deadlock-mods/ui/components/input", () => ({
  Input: (props: NoteInputProps) => {
    noteInput = props;
    return <input readOnly value={props.value} />;
  },
}));
mock.module("./squad-pick-add-dialog", () => ({
  SquadPickAddDialog: () => null,
}));
mock.module("./squad-pick-menu", () => ({
  SquadPickMenu: ({
    onEditNote,
    onRemove,
  }: {
    onEditNote?: () => void;
    onRemove: () => void;
  }) => {
    if (onEditNote) clicks.push({ label: text.editNote, onClick: onEditNote });
    clicks.push({ label: REMOVE_FOR_EVERYONE, onClick: onRemove });
    return null;
  },
}));
mock.module("@/components/mod-browsing/mod-button", () => ({
  default: ({
    remoteMod,
    refuseIfGameRunning,
  }: {
    remoteMod: CatalogMod;
    refuseIfGameRunning?: boolean;
  }) => {
    installs.push({ remoteId: remoteMod.remoteId, refuseIfGameRunning });
    return null;
  },
}));
mock.module("@deadlock-mods/ui/components/avatar", () => ({
  Avatar: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  AvatarImage: () => null,
  AvatarFallback: ({ children }: { children: ReactNode }) => <i>{children}</i>,
}));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({
    children,
    onClick = () => undefined,
  }: {
    children: ReactNode;
    onClick?: () => void;
  }) => {
    clicks.push({ label: String(children), onClick });
    return <button type='button'>{children}</button>;
  },
}));

const { SquadPicks } = await import("./squad-picks");
const { SquadPickNoteEditor } = await import("./squad-pick-note-editor");

const OWNER = "76561198000000001";
const ADDER = "76561198000000002";
const OTHER = "76561198000000003";

const pick = (
  remoteId: string,
  note: string | null = null,
  usedBy?: string[],
): SquadPick => ({
  remoteId,
  note,
  addedBy: ADDER,
  addedAt: "2026-11-29T00:00:00.000Z",
  usedBy,
});

const member = (steamId: string, displayName: string) => ({
  steamId,
  displayName,
  sharesSkins: true,
  joinedAt: "2026-11-29T00:00:00.000Z",
  loadout: null,
});

const squadWith = (picks: SquadPick[] | undefined): Squad => ({
  id: "squad-1",
  name: "Friends",
  ownerSteamId: OWNER,
  expiresAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  members: [
    member(OWNER, "Owner"),
    member(ADDER, "Alex"),
    member(OTHER, "Kai"),
  ],
  picks,
});

const listed = (overrides: Partial<CatalogMod> & { remoteId: string }) => ({
  name: `Mod ${overrides.remoteId}`,
  category: ModCategory.SKINS,
  hero: null,
  isNSFW: false,
  downloadable: true,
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

beforeEach(() => {
  state = {
    allowNsfwFromSquads: false,
    nsfwSettings: {
      hideNSFW: false,
      rememberPerItemOverrides: false,
      blurStrength: 16,
      disableBlur: false,
    },
    perItemNSFWOverrides: {},
    setPerItemNSFWOverride: () => undefined,
    dismissedSquadPicks: {},
    dismissSquadPick,
    localMods: [],
  };
  catalog = new Map(
    [
      listed({ remoteId: "100", name: "Haze tweaks" }),
      listed({ remoteId: "200", name: "Spicy Haze", isNSFW: true }),
    ].map((mod) => [mod.remoteId, mod]),
  );
  gameRunning = false;
});

const render = (squad: Squad, steamId = OTHER) => {
  clicks.length = 0;
  installs.length = 0;
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SquadsSessionProvider serverOrigin='https://sync.test' steamId={steamId}>
        <SquadPicks squad={squad} />
      </SquadsSessionProvider>
    </I18nextProvider>,
  );
};

const labels = () => clicks.map((click) => click.label);
const HIDE = "squads.ownServer.picks.hide";
const REMOVE_FOR_EVERYONE = "squads.ownServer.picks.removeForEveryone";

/** renderToStaticMarkup escapes quotes and apostrophes in text. */
const escaped = (text: string) =>
  text.replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

describe("squad picks", () => {
  it("is absent when the server sends no picks", () => {
    expect(render(squadWith(undefined))).toBe("");
  });

  it("shows the note, the adder and an install that refuses while the game runs", () => {
    const html = render(squadWith([pick("100", "Try this one")]));
    expect(html).toContain("Haze tweaks");
    expect(html).toContain(
      escaped(i18n.t("squads.ownServer.picks.note", { note: "Try this one" })),
    );
    expect(html).toContain("Suggested by Alex");
    expect(installs).toEqual([{ remoteId: "100", refuseIfGameRunning: true }]);
  });

  it("labels a pick by its category, not by the hero it names", () => {
    catalog.set(
      "734479",
      listed({
        remoteId: "734479",
        category: ModCategory.GAMEPLAY_MODIFICATIONS,
        hero: "Haze",
      }),
    );
    const html = render(squadWith([pick("734479")]));
    expect(html).toContain(en.modCategories.gameplay);
    expect(html).not.toContain(en.modCategories.skins);
  });

  it("shows a pick already in the library as such, with no install", () => {
    state.localMods = [{ remoteId: "100" }];
    const html = render(squadWith([pick("100")]));
    expect(installs).toEqual([]);
    expect(html).toContain(i18n.t("squads.ownServer.picks.inLibrary"));
  });

  it("offers no install while the game runs", () => {
    gameRunning = true;
    const html = render(squadWith([pick("100")]));
    expect(installs).toEqual([]);
    expect(html).toContain(text.closeGame);
  });

  it("offers no install for a mod the catalog does not allow", () => {
    catalog.set("300", listed({ remoteId: "300", downloadable: false }));
    const html = render(squadWith([pick("300")]));
    expect(installs).toEqual([]);
    expect(html).toContain(text.unavailable);
  });

  it("shows a pick the catalog lacks as its id with a GameBanana link and no install", () => {
    const html = render(squadWith([pick("404", "Trust me")]));
    expect(installs).toEqual([]);
    expect(html).toContain(">404</p>");
    expect(html).toContain(
      escaped(i18n.t("squads.ownServer.picks.note", { note: "Trust me" })),
    );
    expect(labels()).toContain(text.openOnGameBanana);
    expect(html).not.toContain("<img");
  });

  it("shows the cover and names a skin by its hero", () => {
    catalog.set(
      "500",
      listed({
        remoteId: "500",
        hero: "Haze",
        thumbnailUrl: "https://img/500",
      }),
    );
    const html = render(squadWith([pick("500")]));
    expect(html).toContain('src="https://img/500"');
    expect(html).toContain("Haze</p>");
    expect(html).not.toContain(en.modCategories.skins);
  });

  it("hides NSFW picks unless NSFW from squads is allowed, then blurs their cover", () => {
    catalog.set(
      "200",
      listed({
        remoteId: "200",
        name: "Spicy Haze",
        isNSFW: true,
        thumbnailUrl: "https://img/200",
      }),
    );
    const squad = squadWith([pick("200")]);
    expect(render(squad)).not.toContain("Spicy Haze");

    state.allowNsfwFromSquads = true;
    blurred.length = 0;
    expect(render(squad)).toContain("Spicy Haze");
    expect(blurred).toEqual([true]);

    state.nsfwSettings.hideNSFW = true;
    expect(render(squad)).not.toContain("Spicy Haze");
  });

  it("hides an ignored pick and remembers the ignore", () => {
    render(squadWith([pick("100")]));
    clicks.find((click) => click.label === i18n.t(HIDE))?.onClick();
    expect(dismissSquadPick).toHaveBeenCalledWith("squad-1", "100");

    state.dismissedSquadPicks = { "squad-1:100": true };
    const html = render(squadWith([pick("100")]));
    expect(html).not.toContain("Haze tweaks");
    expect(html).toContain(text.empty);
  });

  it("lets only the adder or the owner remove a pick", () => {
    const squad = squadWith([pick("100")]);
    render(squad, OTHER);
    expect(labels()).not.toContain(REMOVE_FOR_EVERYONE);

    render(squad, OWNER);
    expect(labels()).toContain(REMOVE_FOR_EVERYONE);

    render(squad, ADDER);
    clicks.find((click) => click.label === REMOVE_FOR_EVERYONE)?.onClick();
    expect(removePick).toHaveBeenCalledWith("100");
  });

  it("lists who uses a pick with the user first, and nothing from older servers", () => {
    expect(render(squadWith([pick("100", null, [ADDER, OTHER])]))).toContain(
      i18n.t("squads.picks.usedBy", {
        names: `${i18n.t("squads.ownServer.picks.you")}, Alex`,
      }),
    );
    expect(render(squadWith([pick("100", null, [])]))).toContain(
      text.usedByNobody,
    );
    const html = render(squadWith([pick("100")]));
    expect(html).not.toContain(text.usedByNobody);
    expect(html).not.toContain("Used by");
  });

  it("lets only the adder or the owner edit the note, on servers that report users", () => {
    const squad = squadWith([pick("100", "Try this one", [])]);
    render(squad, OTHER);
    expect(labels()).not.toContain(text.editNote);
    render(squad, OWNER);
    expect(labels()).toContain(text.editNote);
    render(squad, ADDER);
    expect(labels()).toContain(text.editNote);

    render(squadWith([pick("100", "Try this one")]), OWNER);
    expect(labels()).not.toContain(text.editNote);
  });
});

describe("squad pick note editor", () => {
  const renderEditor = (note: string | null, onClose = () => undefined) => {
    clicks.length = 0;
    updateNote.mockClear();
    renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <SquadsSessionProvider serverOrigin='https://sync.test' steamId={OTHER}>
          <SquadPickNoteEditor
            onClose={onClose}
            pick={pick("100", note, [])}
            squadId='squad-1'
          />
        </SquadsSessionProvider>
      </I18nextProvider>,
    );
  };
  const press = (key: string, isComposing = false) =>
    noteInput?.onKeyDown({
      key,
      nativeEvent: { isComposing },
      preventDefault: () => undefined,
    });

  it("saves the trimmed note on Enter or Save, and a blank one as no note", () => {
    renderEditor(" Try this one ");
    press("Enter");
    expect(updateNote.mock.calls[0]?.[0]).toEqual({
      remoteId: "100",
      note: "Try this one",
    });

    renderEditor("   ");
    clicks.find((click) => click.label === text.saveNote)?.onClick();
    expect(updateNote.mock.calls[0]?.[0]).toEqual({
      remoteId: "100",
      note: null,
    });
  });

  it("closes without a request when the note is unchanged", () => {
    const onClose = mock(() => undefined);
    renderEditor("Try this one", onClose);
    press("Enter");
    renderEditor(null, onClose);
    clicks.find((click) => click.label === text.saveNote)?.onClick();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(updateNote).not.toHaveBeenCalled();
  });

  it("does not save on the Enter that confirms an input method composition", () => {
    renderEditor(" Try this one ");
    press("Enter", true);
    expect(updateNote).not.toHaveBeenCalled();
  });

  it("closes without saving on Escape or Cancel", () => {
    const onClose = mock(() => undefined);
    renderEditor("Try this one", onClose);
    press("Escape");
    clicks.find((click) => click.label === text.cancelNote)?.onClick();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(updateNote).not.toHaveBeenCalled();
  });
});
