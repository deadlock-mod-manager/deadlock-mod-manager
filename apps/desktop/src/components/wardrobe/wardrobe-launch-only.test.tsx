import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";
import type { SquadsLaunchOnly } from "@/types/generated/SquadsLaunchOnly";

mock.module("react-router", () => ({ useNavigate: () => () => undefined }));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({ children }: { children: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));

const { WardrobeLaunchOnly } = await import("./wardrobe-launch-only");

const render = async (launchOnly: SquadsLaunchOnly | null, failed = false) => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <WardrobeLaunchOnly failed={failed} launchOnly={launchOnly} />
    </I18nextProvider>,
  );
};

describe("WardrobeLaunchOnly", () => {
  it("shows nothing when a pick changes everything", async () => {
    expect(await render(null)).toBe("");
    expect(await render({ kept: [], waiting: [], untracked: [] })).toBe("");
  });

  it("says when the check failed instead of showing nothing", async () => {
    expect(await render(null, true)).toContain(
      "Couldn&#x27;t check what stays until you restart the game.",
    );
  });

  it("names what stays, what waits, and the paks DMM does not manage", async () => {
    const html = await render({
      kept: [
        { family: "soundEvents", files: 2 },
        { family: "heardSounds", files: 3 },
        { family: "abilityIcons", files: 4 },
      ],
      waiting: [{ family: "heroPortraits", files: 6 }],
      untracked: ["pak29_dir.vpk"],
    });
    expect(html).toContain(
      "your launch skin keeps its sound events (2), voice lines and sounds once you have heard them (3 files), ability icons (4).",
    );
    expect(html).toContain("From your next game start: hero portraits (6).");
    expect(html).toContain("pak29_dir.vpk isn&#x27;t managed by DMM");
    expect(html).toContain("Repair mod folder");
  });
});
