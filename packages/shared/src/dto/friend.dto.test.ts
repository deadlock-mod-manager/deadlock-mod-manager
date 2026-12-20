import { describe, expect, it } from "vitest";
import { strangerAvatarUrl } from "./friend.dto";

describe("strangerAvatarUrl", () => {
  it("drops avatar URLs that carry an account ID", () => {
    expect(
      strangerAvatarUrl(
        "https://cdn.discordapp.com/avatars/80351110224678912/a_1b2c.png",
      ),
    ).toBeNull();
    expect(
      strangerAvatarUrl("https://avatars.githubusercontent.com/u/34448643?v=4"),
    ).toBeNull();
  });

  it("keeps hash-keyed Steam avatars", () => {
    const steam =
      "https://avatars.steamstatic.com/0123456789abcdef0123456789abcdef01234567_full.jpg";
    expect(strangerAvatarUrl(steam)).toBe(steam);
  });
});
