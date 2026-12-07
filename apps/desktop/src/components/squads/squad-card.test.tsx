import { beforeAll, describe, expect, it, mock } from "bun:test";
import type { Squad } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";
import { SquadsSessionProvider } from "./squads-session-provider";

const idle = () => ({ mutate: () => {}, isPending: false });
const none = () => null;

mock.module("@/lib/squads/use-squads", () => ({
  useCreateInvite: idle,
  useKickMember: idle,
}));
mock.module("./squad-menu", () => ({ SquadMenu: none }));
mock.module("./invite-code-dialog", () => ({ InviteCodeDialog: none }));
mock.module("./invite-steam-friends-dialog", () => ({
  InviteSteamFriendsDialog: none,
}));
mock.module("./squad-member-row", () => ({ SquadMemberRow: none }));
mock.module("./member-row-self", () => ({ MemberRowSelf: none }));
mock.module("./squad-picks", () => ({ SquadPicks: none }));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({ children }: { children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));

const { SquadCard } = await import("./squad-card");

const OWNER = "76561198000000001";

const squadWith = (invitations: Squad["invitations"]): Squad => ({
  id: "squad-1",
  name: "Night owls",
  ownerSteamId: OWNER,
  expiresAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  members: [],
  invitations,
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

const render = (squad: Squad, steamId = OWNER) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SquadsSessionProvider serverOrigin='https://sync.test' steamId={steamId}>
        <SquadCard squad={squad} />
      </SquadsSessionProvider>
    </I18nextProvider>,
  );

const { button } = en.squads.inviteFriends;

describe("squad card", () => {
  it("offers Steam friend invitations only to the owner of a server that supports them", () => {
    expect(render(squadWith(undefined))).not.toContain(button);
    expect(render(squadWith([]))).toContain(button);
    expect(render(squadWith([]), "76561198000000002")).not.toContain(button);
  });
});
