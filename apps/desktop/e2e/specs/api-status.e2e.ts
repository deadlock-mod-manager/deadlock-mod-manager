import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { step } from "../support/evidence";
import { $, browser, expect } from "@wdio/globals";
import path from "node:path";

describe("API status", () => {
  it("shows API issues, not offline, while only Redis is down", async () => {
    const application = await startApplication();
    await step("read the API status indicator", async () => {
      const bottomBar = $('[data-bottom-bar="true"]');
      await bottomBar.$('[aria-label="API Issues"]').waitForDisplayed();
      await expect(bottomBar.$('[aria-label="API Offline"]')).not.toExist();
      await browser.saveScreenshot(
        path.join(application.roots.world, "artifacts", "api-status.png"),
      );
    });
    await closeApplication(application.roots.world, application.processId);
  });
});
