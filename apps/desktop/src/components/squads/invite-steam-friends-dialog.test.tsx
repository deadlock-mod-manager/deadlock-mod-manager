import { beforeAll, describe, expect, it, mock } from "bun:test";
import type { Squad } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";
import { SquadsSessionProvider } from "./squads-session-provider";
import type { SteamFriendDto } from "@/types/generated/SteamFriendDto";

const Plain = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => <div className={className}>{children}</div>;

let friends: SteamFriendDto[] = [];
let squadUsers: string[] | undefined;
const lookups: { steamIds: string[]; open: boolean }[] = [];

mock.module("@deadlock-mods/ui/components/dialog", () => ({
  Dialog: Plain,
  DialogContent: Plain,
  DialogDescription: Plain,
  DialogFooter: ({ children }: { children: ReactNode }) => (
    <footer>{children}</footer>
  ),
  DialogHeader: Plain,
  DialogTitle: Plain,
}));
mock.module("@deadlock-mods/ui/components/avatar", () => ({
  Avatar: Plain,
  AvatarFallback: ({ children }: { children: ReactNode }) => <i>{children}</i>,
}));
mock.module("@deadlock-mods/ui/components/checkbox", () => ({
  Checkbox: () => <input type='checkbox' />,
}));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({ children }: { children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));
mock.module("@deadlock-mods/ui/components/input", () => ({
  Input: ({ id }: { id?: string }) => <input id={id} />,
}));
mock.module("@deadlock-mods/ui/components/search-input", () => ({
  SearchInput: () => <input type='search' />,
}));
mock.module("@deadlock-mods/ui/components/label", () => ({
  Label: ({ children, htmlFor }: { children: ReactNode; htmlFor: string }) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
}));
mock.module("@deadlock-mods/ui/components/badge", () => ({ Badge: Plain }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { error: () => undefined },
}));
mock.module("@/lib/squads/steam-profile-lookup", () => ({
  useResolveSteamProfile: () => ({
    mutate: () => {},
    reset: () => {},
    isPending: false,
  }),
}));
mock.module("@/lib/auth/token", () => ({ hasTokens: () => true }));
mock.module("@/hooks/use-steam-friends", () => ({
  useSteamFriends: () => ({ data: friends }),
}));
mock.module("@/lib/squads/use-squads", () => ({
  useInviteSteamFriends: () => ({ mutate: () => {}, isPending: false }),
  useRevokeFriendInvitation: () => ({ mutate: () => {}, isPending: false }),
  useSquadUsers: (_origin: string, steamIds: string[], open: boolean) => {
    lookups.push({ steamIds, open });
    return { data: squadUsers };
  },
}));

const { InviteSteamFriendsDialog } =
  await import("./invite-steam-friends-dialog");

const squad: Squad = {
  id: "squad-1",
  name: "Night owls",
  ownerSteamId: "76561198000000001",
  expiresAt: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  members: [],
};

let i18n: I18n;
beforeAll(async () => {
  i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

const render = () =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SquadsSessionProvider
        serverOrigin='https://sync.test'
        steamId='76561198000000001'>
        <InviteSteamFriendsDialog
          invitations={[]}
          onOpenChange={() => {}}
          open
          squad={squad}
        />
      </SquadsSessionProvider>
    </I18nextProvider>,
  );

const between = (html: string, start: string, end: string) =>
  html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

describe("invite steam friends dialog", () => {
  it("keeps the paste field and the footer out of the scrolling friend list", () => {
    friends = [{ steamId64: "76561198000000002", name: "amber" }];
    const html = render();
    const list = between(html, "<ul", "</ul>");
    const paste = between(html, 'for="invite-steam-friend-id"', "<footer");

    expect(list).toContain("overflow-y-auto");
    expect(list).toContain("amber");
    expect(list).not.toContain("invite-steam-friend-id");
    expect(paste).toContain(`>${en.squads.inviteFriends.add}</button>`);
    expect(paste).not.toContain(en.squads.inviteFriends.close);
    expect(html.indexOf("<footer")).toBeGreaterThan(html.indexOf("</ul>"));
  });

  it("loads the Steam avatar lazily without a referrer, over the name's first letter", () => {
    const avatarUrl = `https://avatars.steamstatic.com/${"a".repeat(40)}_medium.jpg`;
    friends = [
      { steamId64: "76561198000000002", name: "amber", avatarUrl },
      { steamId64: "76561198000000003", name: "zed" },
    ];
    const html = render();

    expect(html).toContain(
      `loading="lazy" referrerPolicy="no-referrer" src="${avatarUrl}"`,
    );
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain("<i>A</i>");
    expect(html).toContain("<i>Z</i>");
  });

  it("looks up the friend list while open and badges only the friends found", () => {
    friends = [
      { steamId64: "76561198000000002", name: "amber" },
      { steamId64: "76561198000000003", name: "zed" },
    ];
    squadUsers = ["76561198000000003"];
    lookups.length = 0;
    const html = render();
    squadUsers = undefined;

    expect(lookups.at(-1)).toEqual({
      steamIds: ["76561198000000002", "76561198000000003"],
      open: true,
    });
    const badge = en.squads.inviteFriends.usesSquads;
    expect(html.split(badge)).toHaveLength(2);
    expect(html.indexOf(badge)).toBeGreaterThan(html.indexOf("zed"));
  });
});
