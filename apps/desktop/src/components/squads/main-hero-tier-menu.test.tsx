import { beforeAll, describe, expect, it, mock } from "bun:test";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { MainRoster } from "@/lib/squads/main-priorities";
import en from "@/locales/en.json";

const passThrough = ({ children }: { children?: ReactNode }) => <>{children}</>;
const menuParts = (opener: string) => ({
  Root: passThrough,
  Trigger: passThrough,
  Content: ({ children }: { children?: ReactNode }) => (
    <div data-opener={opener} role='menu'>
      {children}
    </div>
  ),
  Label: passThrough,
  Separator: () => null,
  Item: ({
    children,
    disabled,
  }: {
    children?: ReactNode;
    disabled?: boolean;
  }) => (
    <div aria-disabled={disabled || undefined} role='menuitem'>
      {children}
    </div>
  ),
});
const dropdown = menuParts("click");
mock.module("@deadlock-mods/ui/components/dropdown-menu", () => ({
  DropdownMenu: dropdown.Root,
  DropdownMenuTrigger: dropdown.Trigger,
  DropdownMenuContent: dropdown.Content,
  DropdownMenuLabel: dropdown.Label,
  DropdownMenuSeparator: dropdown.Separator,
  DropdownMenuItem: dropdown.Item,
}));
const context = menuParts("contextmenu");
mock.module("@deadlock-mods/ui/components/context-menu", () => ({
  ContextMenu: context.Root,
  ContextMenuTrigger: context.Trigger,
  ContextMenuContent: context.Content,
  ContextMenuLabel: context.Label,
  ContextMenuSeparator: context.Separator,
  ContextMenuItem: context.Item,
}));

const { MainHeroTierMenu } = await import("./main-hero-tier-menu");

let i18n: I18n;
beforeAll(async () => {
  i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

const render = (node: ReactElement) =>
  renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

const roster: MainRoster = {
  heroes: ["Wraith", "Abrams", "Haze", "Bebop"],
  priorities: { Haze: "high", Bebop: "top" },
};

const chevrons = (html: string) =>
  [...html.matchAll(/data-tier="(\w+)">(.*?)<\/span>/g)].map(
    ([, tier, badge]) => [tier, (badge ?? "").split("<path").length - 1],
  );

const menuItems = (html: string) =>
  [
    ...html.matchAll(
      /<div (aria-disabled="true" )?role="menuitem">(.*?)<\/div>/g,
    ),
  ].map(
    ([, disabled, item]) =>
      `${disabled ? "disabled " : ""}${(item ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()}`,
  );

describe("main hero tier menu", () => {
  const menu = (hero: string) =>
    render(
      <MainHeroTierMenu hero={hero} onChange={() => undefined} roster={roster}>
        <button type='button'>{hero}</button>
      </MainHeroTierMenu>,
    );

  it("checks the current tier and disables what does not apply", () => {
    const html = menu("Haze");
    expect(menuItems(html)).toEqual([
      "disabled Add to roster",
      "Remove from roster",
      "Set priority (current)",
      "Set top priority",
      "Remove priority",
    ]);
    expect(chevrons(html)).toEqual([
      ["high", 1],
      ["top", 2],
    ]);
  });

  it("offers to add a hero out of the roster, straight to a tier if wanted", () => {
    expect(menuItems(menu("Dynamo"))).toEqual([
      "Add to roster",
      "disabled Remove from roster",
      "Set priority",
      "Set top priority",
      "disabled Remove priority",
    ]);
  });

  it("opens on a right click when asked", () => {
    const html = render(
      <MainHeroTierMenu
        hero='Haze'
        onChange={() => undefined}
        openOn='contextmenu'
        roster={roster}>
        <button type='button'>Haze</button>
      </MainHeroTierMenu>,
    );
    expect(html).toContain('data-opener="contextmenu"');
  });

  it("offers nothing that adds a hero once the roster is full", () => {
    const full: MainRoster = {
      heroes: Array.from({ length: MAX_MAIN_HEROES }, (_, i) => `Hero ${i}`),
      priorities: {},
    };
    const html = render(
      <MainHeroTierMenu hero='Dynamo' onChange={() => undefined} roster={full}>
        <button type='button'>Dynamo</button>
      </MainHeroTierMenu>,
    );
    expect(menuItems(html)).toEqual([
      "disabled Add to roster",
      "disabled Remove from roster",
      "disabled Set priority",
      "disabled Set top priority",
      "disabled Remove priority",
    ]);
  });
});
