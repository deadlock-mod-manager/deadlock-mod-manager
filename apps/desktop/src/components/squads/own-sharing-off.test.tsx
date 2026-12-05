import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

const setShareSkins = mock((_share: boolean) => undefined);
const clicks: Array<() => void> = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(
    select: (state: { setShareSkins: typeof setShareSkins }) => T,
  ): T => select({ setShareSkins }),
}));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick: () => void;
  }) => {
    clicks.push(onClick);
    return <button type='button'>{children}</button>;
  },
}));

const { OwnSharingOff } = await import("./own-sharing-off");

describe("own sharing off", () => {
  it("says sharing is off and turns the sharing switch on", async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: "en",
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });

    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <OwnSharingOff />
      </I18nextProvider>,
    );
    clicks[0]?.();

    expect(html).toContain(en.squads.member.ownSharingOff);
    expect(html).toContain(en.squads.member.shareMySkins);
    expect(setShareSkins).toHaveBeenCalledWith(true);
  });
});
