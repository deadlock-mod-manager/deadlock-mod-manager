import { describe, expect, it, mock } from "bun:test";
import { createInstance } from "i18next";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import en from "@/locales/en.json";

mock.module("@deadlock-mods/ui/components/progress", () => ({
  Progress: ({ value }: { value: number }) => (
    <div aria-valuenow={value} role='progressbar' />
  ),
}));

const { SkinDownloadBar } = await import("./skin-download-bar");

const MB = 1024 * 1024;

describe("skin download bar", () => {
  it("shows the skin, its percent and its size beside the bar, and the percent alone without a size", async () => {
    const i18n = createInstance();
    await i18n.init({
      lng: "en",
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });
    const render = (totalBytes: number) =>
      renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <SkinDownloadBar
            download={{ percent: 45.6, doneBytes: 3.2 * MB, totalBytes }}
            name='Haze: Makoto Niijima as Haze'
          />
        </I18nextProvider>,
      );

    const sized = render(7.1 * MB);
    expect(sized).toContain(
      "Downloading Haze: Makoto Niijima as Haze (45%, 3.20 MB of 7.10 MB)",
    );
    expect(sized).toContain('aria-valuenow="45"');
    expect(render(0)).toContain(
      "Downloading Haze: Makoto Niijima as Haze (45%)",
    );
  });
});
