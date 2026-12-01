import { beforeAll, describe, expect, it, mock } from "bun:test";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { MainRoster } from "@/lib/squads/main-priorities";
import en from "@/locales/en.json";

const passThrough = ({ children }: { children?: ReactNode }) => <>{children}</>;
mock.module("@/components/heroes/hero-icon", () => ({
  HeroIcon: () => null,
}));
mock.module("@deadlock-mods/ui/components/tooltip", () => ({
  Tooltip: passThrough,
  TooltipContent: () => null,
  TooltipTrigger: passThrough,
}));
mock.module("@deadlock-mods/ui/components/dropdown-menu", () => ({
  DropdownMenu: passThrough,
  DropdownMenuTrigger: passThrough,
  DropdownMenuContent: ({ children }: { children?: ReactNode }) => (
    <div role='menu'>{children}</div>
  ),
  DropdownMenuLabel: passThrough,
  DropdownMenuSeparator: () => null,
  DropdownMenuItem: ({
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
}));

const { MainHeroRoster } = await import("./main-hero-roster");
const { MainHeroCard } = await import("./main-hero-card");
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

describe("main hero roster", () => {
  it("lists the picks top priority first, then priority, then by name, without rank numbers", () => {
    const html = render(
      <MainHeroRoster onChange={() => undefined} roster={roster} />,
    );
    const buttons = [...html.matchAll(/<button aria-label="([^"]+)"/g)].map(
      ([, label]) => label,
    );

    expect(buttons).toEqual([
      "Bebop, top priority",
      "Haze, priority",
      "Abrams, in your roster without priority",
      "Wraith, in your roster without priority",
    ]);
    expect(html).not.toMatch(/>\s*[1-4]\s*</);
  });
});

describe("main hero card", () => {
  const card = (hero: string, full = false) =>
    render(
      <MainHeroCard
        full={full}
        hero={hero}
        onChange={() => undefined}
        roster={roster}
      />,
    ).replace(/<div role="menu">.*<\/div>/, "");

  it.each([
    ["Bebop", "Bebop, top priority", [["top", 2]]],
    ["Haze", "Haze, priority", [["high", 1]]],
    ["Abrams", "Abrams, in your roster without priority", []],
  ])("shows %s picked with its tier badge", (hero, label, badges) => {
    const html = card(hero);
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain("data-picked");
    expect(chevrons(html.replace(/<button[^>]*>/, ""))).toEqual(badges);
  });

  it("dims a hero out of the roster and offers to add it", () => {
    const html = card("Dynamo");
    expect(html).toContain('aria-label="Dynamo, not in your roster"');
    expect(html).not.toContain("data-picked");
    expect(html).not.toContain("main-tier-badge");
    expect(html).toContain("main-hero-card-add");
  });

  it("names the hero and the full roster when it cannot be added", () => {
    expect(card("Dynamo", true)).toContain(
      'aria-label="Dynamo. Your roster is full. Remove a hero to add another."',
    );
  });
});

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
});
