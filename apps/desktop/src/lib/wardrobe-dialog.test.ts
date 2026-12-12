import { beforeEach, describe, expect, it } from "bun:test";
import { useWardrobeDialog } from "./wardrobe-dialog";

describe("wardrobe dialog", () => {
  beforeEach(() =>
    useWardrobeDialog.setState({ open: false, opener: null, hero: null }),
  );

  it("opens once and closes", () => {
    const { show, hide } = useWardrobeDialog.getState();

    show(undefined, "Graves");
    show(undefined, "Haze");
    expect(useWardrobeDialog.getState()).toMatchObject({
      open: true,
      opener: null,
      hero: "Graves",
    });

    hide();
    expect(useWardrobeDialog.getState().open).toBe(false);
  });

  it("opens on the hero asked for, and clears it on close", () => {
    const { show, hide } = useWardrobeDialog.getState();

    show(undefined, "Haze");
    expect(useWardrobeDialog.getState().hero).toBe("Haze");

    hide();
    expect(useWardrobeDialog.getState().hero).toBeNull();
  });
});
