import { $, browser, expect } from "@wdio/globals";
import assert from "node:assert/strict";
import path from "node:path";
import { startApplication } from "../support/application";
import { closeApplication } from "../support/application-exit";
import { openSettings, setSwitch } from "../support/settings-actions";
import { reveal } from "../support/ui";

const shell = 'iframe[title="E2E Probe"]';

describe("External plugin on CEF", () => {
  it("relays worker calls only for the current sandboxed view", async () => {
    const application = await startApplication();
    await openSettings("experimental");
    await expect($("#experimental-plugins")).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await setSwitch("#experimental-plugins", true);
    const { pluginId, token } = await browser.execute(
      async (archivePath) => {
        const { invoke } = window["__TAURI_INTERNALS__"];
        const { id, packageHash } = await invoke<{
          id: string;
          packageHash: string;
        }>("external_plugins_install", { archivePath });
        await invoke("external_plugins_grant", {
          pluginId: id,
          expectedHash: packageHash,
        });
        await invoke("external_plugins_enable", {
          pluginId: id,
          enabled: true,
        });
        const view = await invoke<string>("external_plugins_open_view", {
          pluginId: id,
        });
        return { pluginId: id, token: view };
      },
      path.join(application.roots.world, "probe.dmmplugin"),
    );

    const link = await $(`a[href="/ext/${pluginId}"]`);
    await reveal(link);
    await link.click();
    await browser.switchFrame($(shell));
    await $("iframe").waitForExist();
    await browser.execute(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective === "frame-src") {
          document.documentElement.dataset.blocked = event.blockedURI;
        }
      });
    });
    await browser.switchFrame($("iframe"));
    await expect($("output")).toHaveText('{"ok":true,"value":"worker"}');
    await expect($("body")).toHaveAttribute("lang", "en");
    const guest = await browser.execute(() => ({
      origin: window.origin,
      ipc: Boolean(window["__TAURI_INTERNALS__"]?.invoke),
      destination: document.querySelector("a")?.origin,
    }));
    expect(guest.origin).toBe("null");
    expect(guest.ipc).toBe(false);
    assert(guest.destination);
    await browser.execute(async (origin) => {
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective === "connect-src") {
          document.documentElement.dataset.blocked = event.blockedURI;
        }
      });
      await fetch(`${origin}/plugin-request`).catch(() => undefined);
    }, guest.destination);
    await expect($("html")).toHaveAttribute(
      "data-blocked",
      expect.stringContaining(guest.destination),
    );
    await $("a").click();
    await browser.switchFrame(null);
    await browser.switchFrame($(shell));
    await expect($("html")).toHaveAttribute(
      "data-blocked",
      expect.stringContaining(guest.destination),
    );
    await browser.switchFrame(null);

    const denied = await browser.execute(
      async (id, staleToken) => {
        const { invoke } = window["__TAURI_INTERNALS__"];
        await invoke("external_plugins_revoke", { pluginId: id });
        return invoke("external_plugins_frame_call", {
          token: staleToken,
          command: "probe",
          payloadJson: "{}",
        }).then(
          () => null,
          (error: { kind: string; message: string }) => error,
        );
      },
      pluginId,
      token,
    );
    expect(denied).toMatchObject({
      kind: "externalPluginSession",
      message: expect.stringContaining("session_revoked"),
    });
    await expect($(shell)).not.toExist();
    await closeApplication(application.roots.world, application.processId);
  });
});
