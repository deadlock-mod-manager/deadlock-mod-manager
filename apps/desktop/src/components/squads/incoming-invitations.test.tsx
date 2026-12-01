import { beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import type { IncomingFriendInvitation } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

type Friend = { steamId64: string; name: string };
type AcceptInput = {
  squadId: string;
  inviterIsFriend: boolean;
};

const ME = "76561198000000001";
const INVITER = "76561198000000002";

type InvitationsQuery = { data: IncomingFriendInvitation[] | undefined };
type FriendsQuery = { data: Friend[] | undefined; isPending: boolean };

let invitations: InvitationsQuery;
let friends: FriendsQuery;
const accept = mock((_input: AcceptInput) => undefined);
const clicks: { label: string; onClick: () => void }[] = [];

mock.module("@/lib/squads/use-squads", () => ({
  useIncomingInvitations: () => invitations,
  useAcceptFriendInvitation: () => ({ mutate: accept, isPending: false }),
  useDeclineFriendInvitation: () => ({ mutate: () => {}, isPending: false }),
}));
mock.module("@/hooks/use-steam-friends", () => ({
  useSteamFriends: () => friends,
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

const { IncomingInvitations } = await import("./incoming-invitations");

const invitation: IncomingFriendInvitation = {
  squadId: "squad-1",
  squadName: "Night owls",
  inviterSteamId: INVITER,
  inviterDisplayName: "Trusted Name",
  memberCount: 3,
  expiresAt: "2026-12-06T00:00:00.000Z",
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

beforeEach(() => {
  invitations = { data: [invitation] };
  friends = { data: [], isPending: false };
  accept.mockClear();
});

const render = () => {
  clicks.length = 0;
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <IncomingInvitations
        onAccepted={() => {}}
        serverOrigin='https://sync.test'
        steamId={ME}
      />
    </I18nextProvider>,
  );
};

const join = () =>
  clicks.find((click) => click.label === en.squads.invitations.accept);

describe("incoming invitations", () => {
  it("renders nothing when the server has none or cannot list them", () => {
    invitations = { data: undefined };
    expect(render()).toBe("");
  });

  it("waits for the friends list before showing who invited", () => {
    friends = { data: undefined, isPending: true };
    expect(render()).toBe("");
  });

  it("shows a stranger by SteamID with a warning, never by the name they chose, and asks on join", () => {
    const html = render();
    expect(html).toContain("Night owls");
    expect(html).toContain(INVITER);
    expect(html).toContain("not in your Steam friends");
    expect(html).not.toContain("Trusted Name");

    join()?.onClick();
    expect(accept.mock.calls[0]?.[0]).toEqual({
      squadId: "squad-1",
      inviterIsFriend: false,
    });
  });

  it("names a Steam friend from the local friends list", () => {
    friends = {
      data: [{ steamId64: INVITER, name: "Local Name" }],
      isPending: false,
    };
    const html = render();
    expect(html).toContain("From Local Name");
    expect(html).not.toContain("Trusted Name");
    expect(html).not.toContain("not in your Steam friends");

    join()?.onClick();
    expect(accept.mock.calls[0]?.[0]?.inviterIsFriend).toBe(true);
  });
});
