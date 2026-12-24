import { expect, it } from "bun:test";
import { createSnapshotStorage } from "./snapshot-storage";

type Saved = { mods: string[]; theme: string };

const setUp = (save: () => boolean) => {
  const writes: string[] = [];
  const storage = createSnapshotStorage<Saved>({
    getItem: () => null,
    setItem: (_name, value) => {
      writes.push(value);
      return save();
    },
    removeItem: () => undefined,
  });
  if (!storage) throw new Error("No storage");
  const persist = async (state: Saved) => {
    storage.setItem("state", { state, version: 1 });
    await Promise.resolve();
    await Promise.resolve();
  };
  return { writes, save: persist };
};

it("saves again only once a saved field is replaced", async () => {
  const { writes, save } = setUp(() => true);
  const mods = ["one"];

  await save({ mods, theme: "dark" });
  await save({ mods, theme: "dark" });
  expect(writes).toHaveLength(1);

  await save({ mods: ["one", "two"], theme: "dark" });
  expect(writes).toHaveLength(2);
  expect(writes[1]).toContain('"two"');
});

it("retries a save that failed even when nothing changed since", async () => {
  let works = false;
  const { writes, save } = setUp(() => works);
  const state = { mods: ["one"], theme: "dark" };

  await save(state);
  works = true;
  await save(state);
  await save(state);
  expect(writes).toHaveLength(2);
});
