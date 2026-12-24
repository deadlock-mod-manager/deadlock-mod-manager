import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("Flatpak exposes Discord IPC sockets without granting access to the full session bus", () => {
  const manifest = readFileSync(
    new URL(
      "../../apps/desktop/flatpak/dev.stormix.deadlock-mod-manager.yml",
      import.meta.url,
    ),
    "utf8",
  );
  const parsed = Bun.YAML.parse(manifest);
  expect(parsed).not.toHaveProperty(
    "finish-args",
    expect.arrayContaining(["--socket=session-bus"]),
  );

  // discord-rich-presence searches slots 0–9 and the folders of Discord's Flatpaks.
  const sockets = Array.from(
    { length: 10 },
    (_, slot) => `--filesystem=xdg-run/discord-ipc-${slot}`,
  );
  expect(parsed).toHaveProperty(
    "finish-args",
    expect.arrayContaining([
      ...sockets,
      "--filesystem=xdg-run/app/com.discordapp.Discord:create",
      "--filesystem=xdg-run/app/com.discordapp.DiscordCanary:create",
      "--filesystem=xdg-run/.flatpak/dev.vencord.Vesktop/xdg-run",
    ]),
  );
});
