import { create } from "zustand";
import { revealForPrompt } from "@/lib/silent-launch";
import type { MissingSkinsGroup } from "./launch-missing-skins";

type MissingSkinsChoice = "download" | "skip" | "cancel";

export type MissingSkinsAnswer = {
  choice: MissingSkinsChoice;
  /** Never set with "cancel". */
  remember: boolean;
};

type MissingSkinsRequest = {
  id: number;
  groups: readonly MissingSkinsGroup[];
  resolve: (answer: MissingSkinsAnswer) => void;
};

export const useMissingSkinsPrompt = create<{
  request: MissingSkinsRequest | null;
}>()(() => ({ request: null }));

let nextId = 0;

export const answerMissingSkins = (answer: MissingSkinsAnswer): void => {
  useMissingSkinsPrompt.getState().request?.resolve(answer);
  useMissingSkinsPrompt.setState({ request: null });
};

/** A newer launch replaces an unanswered prompt, which then counts as cancelled. */
export const askMissingSkins = (
  groups: readonly MissingSkinsGroup[],
): Promise<MissingSkinsAnswer> => {
  answerMissingSkins({ choice: "cancel", remember: false });
  void revealForPrompt();
  return new Promise((resolve) => {
    nextId += 1;
    useMissingSkinsPrompt.setState({
      request: { id: nextId, groups, resolve },
    });
  });
};
