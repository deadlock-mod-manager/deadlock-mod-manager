import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import en from "@/locales/en.json";

let squadsEnabled = false;

mock.module("@/hooks/use-experimental-feature", () => ({
  useExperimentalFeature: (feature: string) =>
    feature === "squads" && squadsEnabled,
}));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(
    select: (state: { syncServerUrl: null; setSyncServerUrl: () => void }) => T,
  ): T => select({ syncServerUrl: null, setSyncServerUrl: () => undefined }),
}));

mock.module("@/components/squads/squads-server", () => ({
  SquadsServer: () => null,
}));
mock.module("@/components/squads/join-link-dialog", () => ({
  JoinLinkDialog: () => null,
}));
mock.module("@/hooks/use-auth", () => ({
  useAuth: () => ({ isAuthenticated: false, isLoading: false }),
}));
mock.module("@/components/user/auth-modal", () => ({
  default: () => <button data-sign-in type='button' />,
}));

type ControlProps = { id?: string; children?: ReactNode };
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({ children }: ControlProps) => (
    <button type='button'>{children}</button>
  ),
}));
mock.module("@deadlock-mods/ui/components/input", () => ({
  Input: ({ id }: ControlProps) => <input id={id} />,
}));
mock.module("@deadlock-mods/ui/components/label", () => ({
  Label: ({ children }: ControlProps) => <label>{children}</label>,
}));

const { default: Squads } = await import("./squads");

const render = async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={["/squads"]}>
        <Squads />
      </MemoryRouter>
    </I18nextProvider>,
  );
};

describe("squads experimental switch", () => {
  it("shows no Squads page while off", async () => {
    squadsEnabled = false;
    expect(await render()).not.toContain(en.squads.page.title);
  });

  it("offers the sign-in once on", async () => {
    squadsEnabled = true;
    const html = await render();
    expect(html).toContain(en.squads.page.title);
    expect(html).toContain("data-sign-in");
  });
});
