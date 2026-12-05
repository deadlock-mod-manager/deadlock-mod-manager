import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { MissingSkinsAnswer } from "@/lib/squads/missing-skins-prompt";
import en from "@/locales/en.json";

const clicks = new Map<string, () => void>();
const Plain = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => <div className={className}>{children}</div>;

mock.module("@deadlock-mods/ui/components/dialog", () => ({
  Dialog: Plain,
  DialogContent: Plain,
  DialogDescription: Plain,
  DialogFooter: Plain,
  DialogHeader: Plain,
  DialogTitle: Plain,
}));
mock.module("@deadlock-mods/ui/components/checkbox", () => ({
  Checkbox: () => <input type='checkbox' />,
}));
mock.module("@deadlock-mods/ui/components/label", () => ({ Label: Plain }));
mock.module("@deadlock-mods/ui/components/button", () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: string;
    onClick: () => void;
  }) => {
    clicks.set(children, onClick);
    return <button type='button'>{children}</button>;
  },
}));

const { MissingSkinsDialog } = await import("./missing-skins-dialog");

describe("missing skins dialog", () => {
  it("lists each friend's missing skins with their size and never remembers a cancel", async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: "en",
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });
    const answers: MissingSkinsAnswer[] = [];

    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <MissingSkinsDialog
          groups={[
            {
              memberId: "alice",
              memberName: "Alice",
              modNames: ["Haze", "Monochrome Haze"],
              bytes: 44 * 1024 * 1024,
            },
            {
              memberId: "bob",
              memberName: "Bob",
              modNames: ["Vindicta"],
              bytes: 0,
            },
          ]}
          onAnswer={(answer) => answers.push(answer)}
        />
      </I18nextProvider>,
    );
    clicks.get(en.squads.launchMissing.cancel)?.();
    clicks.get(en.squads.launchMissing.skip)?.();
    clicks.get(en.squads.launchMissing.download)?.();

    expect(html).toContain("Alice: Haze, Monochrome Haze");
    expect(html).toContain("(44.00 MB)");
    expect(html).toContain("Bob: Vindicta</li>");
    expect(html).toContain(
      `<div class="flex-col gap-2 sm:flex-col sm:space-x-0"><button type="button">${en.squads.launchMissing.cancel}</button><button type="button">${en.squads.launchMissing.skip}</button><button type="button">${en.squads.launchMissing.download}</button></div>`,
    );
    expect(answers).toEqual([
      { choice: "cancel", remember: false },
      { choice: "skip", remember: false },
      { choice: "download", remember: false },
    ]);
  });
});
