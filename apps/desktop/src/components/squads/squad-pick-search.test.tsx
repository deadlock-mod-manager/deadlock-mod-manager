import { beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { createInstance, type i18n as I18n } from "i18next";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

type SearchState = {
  data?: { items: { remoteId: string; name: string; downloadable: boolean }[] };
  isError: boolean;
  isFetching: boolean;
};

let debounced: string | null;
let search: SearchState;

mock.module("@tanstack/react-query", () => ({
  skipToken: Symbol("skipToken"),
  useQuery: () => search,
}));
mock.module("@/hooks/use-debounced-value", () => ({
  useDebouncedValue: () => debounced,
}));
mock.module("@/lib/store", () => ({
  usePersistedStore: <T,>(
    select: (value: { nsfwSettings: { hideNSFW: boolean } }) => T,
  ): T => select({ nsfwSettings: { hideNSFW: false } }),
}));
mock.module("@deadlock-mods/ui/components/command", () => ({
  Command: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CommandInput: () => <input />,
  CommandList: ({ children }: { children: ReactNode }) => <ul>{children}</ul>,
  CommandEmpty: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  CommandItem: ({ children }: { children: ReactNode }) => <li>{children}</li>,
}));
mock.module("@deadlock-mods/ui/components/label", () => ({
  Label: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
mock.module("./squad-pick-result", () => ({
  SquadPickResult: ({ mod }: { mod: { name: string } }) => (
    <span>{mod.name}</span>
  ),
}));

const { SquadPickSearch } = await import("./squad-pick-search");

let i18n: I18n;
beforeAll(async () => {
  i18n = createInstance();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});

beforeEach(() => {
  debounced = null;
  search = { isError: false, isFetching: false };
});

const render = (value: string) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SquadPickSearch
        chosenId={null}
        invalid={false}
        onChoose={() => undefined}
        onValueChange={() => undefined}
        pickedIds={new Set()}
        value={value}
      />
    </I18nextProvider>,
  );

const { picks: text } = en.squads;

describe("squad pick search", () => {
  it("hides rows from the previous text until the new search runs", () => {
    debounced = "ha";
    search = {
      data: {
        items: [{ remoteId: "100", name: "Old match", downloadable: true }],
      },
      isError: false,
      isFetching: false,
    };
    const html = render("haze");
    expect(html).not.toContain("Old match");
    expect(html).toContain(text.searching);

    debounced = "haze";
    expect(render("haze")).toContain("Old match");
  });

  it("reports a failed search instead of no matches", () => {
    debounced = "haze";
    search = { isError: true, isFetching: false };
    const html = render("haze");
    expect(html).toContain(text.searchFailed);
    expect(html).not.toContain(text.noResults);
  });
});
