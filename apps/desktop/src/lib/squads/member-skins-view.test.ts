import { describe, expect, it } from "bun:test";
import { type MemberSkinsView, memberSkinsView } from "./member-skins-view";

const rows: [boolean, boolean, boolean, boolean, MemberSkinsView][] = [
  [true, false, true, true, "ownSharingOff"],
  [true, true, true, true, "loadout"],
  [false, false, true, true, "loadout"],
  [false, true, true, false, "noLoadout"],
  [false, true, false, true, "notSharing"],
];

describe("memberSkinsView", () => {
  it.each(rows)(
    "self %p, sharing switch %p, shares in squad %p, loadout %p: %p",
    (isSelf, shareSkins, sharesSkins, hasLoadout, view) => {
      expect(
        memberSkinsView({ isSelf, shareSkins, sharesSkins, hasLoadout }),
      ).toBe(view);
    },
  );
});
