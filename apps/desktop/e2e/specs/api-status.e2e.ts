import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { captureView } from "../support/ui";
import { $, browser } from "@wdio/globals";

describe("API status", () => {
  it("shows API issues, not offline, while only Redis is down", async () => {
    const application = await startApplication();
    await step("read the API status indicator", async () => {
      await browser.execute(() => localStorage.setItem("i18nextLng", "en"));
      await browser.refresh();
      await $('[data-bottom-bar="true"]')
        .$('[aria-label="API Issues"]')
        .waitForDisplayed();
      await captureView(application.roots.world, "api-status.png");
    });
    await closeApplication(application.roots.world, application.processId);
  });
});
