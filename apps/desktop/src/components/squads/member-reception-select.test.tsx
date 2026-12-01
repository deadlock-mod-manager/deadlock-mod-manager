import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";
import type { ReceptionMode } from "@/lib/store/slices/sync-server";

type State = {
  memberReception: Record<string, ReceptionMode>;
  receptionDefault: ReceptionMode | null;
  askOnlySquads: string[];
  setMemberReception: () => void;
};
let state: State = {
  memberReception: {},
  receptionDefault: null,
  askOnlySquads: [],
  setMemberReception: () => undefined,
};

mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(select: (value: State) => T): T => select(state),
}));
const passThrough = ({ children }: { children?: ReactNode }) => <>{children}</>;
mock.module("@deadlock-mods/ui/components/label", () => ({
  Label: passThrough,
}));
mock.module("@deadlock-mods/ui/components/select", () => ({
  Select: passThrough,
  SelectContent: () => null,
  SelectItem: passThrough,
  SelectTrigger: passThrough,
  SelectValue: passThrough,
}));

const { MemberReceptionSelect } = await import("./member-reception-select");

const render = async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <MemberReceptionSelect squadId='s' steamId='m' />
    </I18nextProvider>,
  );
};

describe("member reception select", () => {
  it("shows the inherited default when the friend has no choice", async () => {
    state = { ...state, memberReception: {}, receptionDefault: "ignore" };
    expect(await render()).toContain("Do not use their skins (default)");
  });

  it("shows the friend's own choice without the default suffix", async () => {
    state = { ...state, memberReception: { "s:m": "auto" } };
    const html = await render();
    expect(html).toContain("Wear their skins automatically");
    expect(html).not.toContain("(default)");
  });
});
