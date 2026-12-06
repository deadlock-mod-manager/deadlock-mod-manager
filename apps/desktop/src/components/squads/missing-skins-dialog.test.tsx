import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { MissingSkinsAnswer } from "@/lib/squads/missing-skins-prompt";
import en from "@/locales/en.json";

const clicks = new Map<string, () => void>();
let closeDialog: () => void = () => {};
const Plain = ({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) => <div className={className}>{children}</div>;

mock.module("@deadlock-mods/ui/components/dialog", () => ({
  Dialog: ({
    children,
    onOpenChange,
  }: {
    children?: ReactNode;
    onOpenChange: (open: boolean) => void;
  }) => {
    closeDialog = () => onOpenChange(false);
    return <div>{children}</div>;
  },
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
mock.module("./steam-friend-avatar", () => ({ SteamFriendAvatar: () => null }));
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
    const copy = en.squads.redesign.f.missing;
    closeDialog();
    clicks.get(copy.skip)?.();
    clicks.get(copy.download)?.();

    expect(html).toContain("Haze, Monochrome Haze");
    expect(html).toContain("44.00 MB");
    expect(html).toMatch(/Bob<\/span><span[^>]*>Vindicta<\/span><\/div><\/li>/);
    expect(html.indexOf(copy.skip)).toBeLessThan(html.indexOf(copy.download));
    expect(answers).toEqual([
      { choice: "cancel", remember: false },
      { choice: "skip", remember: false },
      { choice: "download", remember: false },
    ]);
  });
});
