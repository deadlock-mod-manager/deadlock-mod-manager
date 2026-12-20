import { afterEach, describe, expect, it } from "bun:test";
import {
  latestActivityId,
  MAX_SQUAD_ACTIVITY,
  placedSince,
  useSquadActivity,
} from "./squad-activity";

const { record } = useSquadActivity.getState();

afterEach(() => useSquadActivity.setState({ events: [] }));

describe("squad activity", () => {
  it("keeps the newest events first and drops the oldest past the cap", () => {
    for (let index = 0; index <= MAX_SQUAD_ACTIVITY; index++) {
      record({ kind: "placed", heroKey: `hero-${index}` });
    }
    const { events } = useSquadActivity.getState();
    expect(events).toHaveLength(MAX_SQUAD_ACTIVITY);
    expect(events[0]?.heroKey).toBe(`hero-${MAX_SQUAD_ACTIVITY}`);
    expect(events.at(-1)?.heroKey).toBe("hero-1");
  });

  it("adds an event with a listed key only once", () => {
    record({ kind: "deferred", heroKey: "Haze", key: "defer:haze" });
    record({ kind: "deferred", heroKey: "Haze", key: "defer:haze" });
    record({ kind: "placed", heroKey: "Haze" });
    record({ kind: "placed", heroKey: "Haze" });
    expect(useSquadActivity.getState().events).toHaveLength(3);
  });

  it("counts only the skins placed after a mark", () => {
    record({ kind: "placed", heroKey: "Haze" });
    const mark = latestActivityId();
    record({ kind: "placed", heroKey: "Seven" });
    record({ kind: "restored", heroKey: "Haze" });
    record({ kind: "failed", heroKey: "Lash" });
    expect(placedSince(mark)).toBe(1);
  });
});
