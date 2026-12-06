import type { MainRoster } from "./main-priorities";

const sameHeroes = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((hero, index) => hero === b[index]);

const samePriorities = (
  a: MainRoster["priorities"],
  b: MainRoster["priorities"],
): boolean => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((hero) => a[hero] === b[hero])
  );
};

/** An empty list only goes out to take back mains the server may still show: older servers refuse it. */
export const shouldSendMains = (
  roster: MainRoster,
  lastSent: MainRoster | undefined,
  clearedThisSession: boolean,
): boolean => {
  if (
    lastSent !== undefined &&
    sameHeroes(lastSent.heroes, roster.heroes) &&
    samePriorities(lastSent.priorities, roster.priorities)
  ) {
    return false;
  }
  return (
    roster.heroes.length > 0 ||
    clearedThisSession ||
    (lastSent?.heroes.length ?? 0) > 0
  );
};
