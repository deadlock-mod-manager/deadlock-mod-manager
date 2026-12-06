import { describe, expect, it } from "bun:test";
import type { GameActivity } from "@deadlock-mods/shared";
import { type ActivityLabel, activityLabel } from "./activity-label";

const CASES: [GameActivity | null | undefined, ActivityLabel][] = [
  [undefined, { key: "squads.member.playing", hero: null }],
  [null, { key: "squads.member.playing", hero: null }],
  [{ phase: "menu" }, { key: "squads.activity.menu", hero: null }],
  [{ phase: "hideout" }, { key: "squads.activity.hideout", hero: null }],
  [{ phase: "queue" }, { key: "squads.activity.queue", hero: null }],
  [{ phase: "match" }, { key: "squads.activity.match", hero: null }],
  [
    { phase: "match", heroKey: "haze" },
    { key: "squads.activity.matchAs", hero: "Haze" },
  ],
  [
    { phase: "match", heroKey: "inferno" },
    { key: "squads.activity.matchAs", hero: "Infernus" },
  ],
  [
    { phase: "match", heroKey: "not_a_hero" },
    { key: "squads.activity.match", hero: null },
  ],
];

describe("activityLabel", () => {
  it.each(CASES)("labels %o", (activity, expected) => {
    expect(activityLabel(activity)).toEqual(expected);
  });
});
