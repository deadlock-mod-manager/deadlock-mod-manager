import { beforeEach, describe, expect, it, mock } from "bun:test";

const calls: string[] = [];
let gameRunning = false;
const actualCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...actualCore,
  invoke: async (command: string) => {
    calls.push(command);
    return command === "reveal_main_window";
  },
}));
mock.module("@/lib/tauri-commands", () => ({
  isGameRunning: async () => gameRunning,
}));

const { revealForPrompt, runSilentLaunch } = await import("./silent-launch");

describe("runSilentLaunch", () => {
  beforeEach(() => {
    calls.length = 0;
    gameRunning = false;
  });

  it("keeps the window hidden when the game starts without questions", async () => {
    await runSilentLaunch(async () => {
      gameRunning = true;
    });
    await revealForPrompt();

    expect(calls).toEqual(["cancel_silent_launch"]);
  });

  it("shows the window for a question and hides it once the game runs", async () => {
    await runSilentLaunch(async () => {
      await revealForPrompt();
      gameRunning = true;
    });

    expect(calls).toEqual([
      "reveal_main_window",
      "cancel_silent_launch",
      "hide_main_window",
    ]);
  });

  it("leaves the window up when the game did not start", async () => {
    await runSilentLaunch(async () => undefined);

    expect(calls).toEqual(["cancel_silent_launch", "reveal_main_window"]);
  });
});
