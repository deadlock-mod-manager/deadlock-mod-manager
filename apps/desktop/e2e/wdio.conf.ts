import path from "node:path";
import { writeFile } from "node:fs/promises";
import {
  parseScenarioId,
  scenarioSpec,
  scenarioTimeoutMs,
} from "./support/scenarios";
import { captureEvidence } from "./support/evidence";

const requiredEnvironment = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value.length === 0)
    throw new Error(`${name} is required`);
  return value;
};

const cdpPort = requiredEnvironment("DMM_E2E_CDP_PORT");
const caseId = parseScenarioId(requiredEnvironment("DMM_E2E_CASE_ID"));
const artifacts = path.resolve(requiredEnvironment("DMM_E2E_ARTIFACTS"));

export const config: WebdriverIO.Config = {
  runner: "local",
  hostname: "127.0.0.1",
  port: Number(requiredEnvironment("DMM_E2E_DRIVER_PORT")),
  path: "/",
  specs: [scenarioSpec(caseId)],
  maxInstances: 1,
  capabilities: [
    {
      browserName: "chrome",
      "wdio:enforceWebDriverClassic": true,
      "goog:chromeOptions": {
        debuggerAddress: `127.0.0.1:${cdpPort}`,
      },
    },
  ],
  logLevel: "warn",
  bail: 0,
  waitforTimeout: 15_000,
  connectionRetryTimeout: 60_000,
  connectionRetryCount: 0,
  framework: "mocha",
  reporters: [["spec", { addConsoleLogs: true }]],
  mochaOpts: {
    ui: "bdd",
    timeout: scenarioTimeoutMs(caseId),
  },
  afterTest: async (test, _context, result): Promise<void> => {
    if (!result.passed) {
      const name = `${process.env.DMM_E2E_PHASE}-${test.title}`
        .replace(/[^a-z0-9_-]+/gi, "-")
        .toLowerCase();
      await captureEvidence(artifacts, {
        screenshot: async () => {
          await browser.saveScreenshot(path.join(artifacts, `${name}.png`));
        },
        dom: async () => {
          await writeFile(
            path.join(artifacts, `${name}.html`),
            await browser.getPageSource(),
          );
        },
      });
    }
  },
};
