import { beforeEach, describe, expect, it } from "bun:test";
import { useWardrobeDialog } from "./wardrobe-dialog";

describe("wardrobe dialog", () => {
  beforeEach(() =>
    useWardrobeDialog.setState({ open: false, opener: null, hero: null }),
  );

  it("opens once and closes", () => {
    const { show, hide } = useWardrobeDialog.getState();

    show();
    show(undefined, "Haze");
    expect(useWardrobeDialog.getState()).toMatchObject({
      open: true,
      opener: null,
      hero: null,
    });

    hide();
    expect(useWardrobeDialog.getState().open).toBe(false);
  });

  it("opens on the hero asked for, and forgets it on the next open", () => {
    const { show, hide } = useWardrobeDialog.getState();

    show(undefined, "Haze");
    expect(useWardrobeDialog.getState().hero).toBe("Haze");

    hide();
    show();
    expect(useWardrobeDialog.getState().hero).toBeNull();
  });
});
