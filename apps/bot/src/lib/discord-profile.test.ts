import { describe, expect, it } from "bun:test";
import { discordUsername } from "./discord-profile";

const user = {
  id: "80351110224678912",
  username: "nelly",
};

describe("discordUsername", () => {
  it("keeps the username only for accounts on unique handles", () => {
    expect(discordUsername({ ...user, discriminator: "0" })).toBe("nelly");
    expect(discordUsername({ ...user, discriminator: "1337" })).toBeNull();
  });
});
