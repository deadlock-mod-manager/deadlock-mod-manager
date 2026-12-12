import { ProviderError } from "@deadlock-mods/common";
import type { EditRestriction, PolicyRule } from "@deadlock-mods/database";
import {
  type LicenseChecklist,
  type LicenseClassification,
  type LicenseVerdict,
  licenseVerdicts,
} from "@deadlock-mods/database/schema/mod-licenses";
import { z } from "zod";
import { descriptionToText } from "../providers/game-banana/utils";

const JEV_URL = "https://api.typesafe.ai/v1/systemone";
const JEV_MODEL = "jev-latest";
const JEV_TIMEOUT_MS = 20_000;
const JEV_COOLDOWN_MS = 10 * 60_000;
const BLOCK_THRESHOLD = 0.8;
/** Below this, Jev reads the license as naming this mod an exception. */
const APPLIES_THRESHOLD = 0.5;
const EXCERPT_LENGTH = 400;

/**
 * Creative Commons statements, in full or as an identifier. Every CC license
 * allows private edits, so these never need a model.
 */
const CREATIVE_COMMONS_PATTERNS = [
  /^this work is licensed under (a|the) creative commons [a-z -]+ \d\.\d( [a-z]+)? license ?\.?$/i,
  /^(cc|creative commons) (by|0)(-(nc|nd|sa))*( \d\.\d)?( (international|unported))?\.?$/i,
];

/** `createdBy` on rules the classifier owns. Rules by anyone else are never touched. */
export const LICENSE_CLASSIFIER = "license-classifier";
export const RESTRICTED_REASON = "The author's license restricts edits";
/** Marks a rule the classifier switched off itself, so a later verdict may restore it. */
export const LIFTED_REASON = "The author's license no longer restricts edits";

/** A rule switched off by a person stays off; one the classifier lifted may return. */
export const isSwitchedOffByPerson = (rule: PolicyRule) =>
  !rule.active && rule.reason !== LIFTED_REASON;

export interface LicenseResult {
  verdict: LicenseVerdict;
  confidence: number;
  classification: LicenseClassification | null;
  modelVersion: string;
}

export interface LicenseInput {
  modName: string;
  text: string;
  checklist: LicenseChecklist;
}

export const licensePlainText = (html: string) =>
  descriptionToText(html).replace(/\s+/g, " ").trim();

/** Settles empty and Creative Commons licenses without a model. */
export const settleInCode = (text: string): LicenseResult | null => {
  if (text === "") {
    return {
      verdict: "not_addressed",
      confidence: 1,
      classification: null,
      modelVersion: "rule",
    };
  }
  if (CREATIVE_COMMONS_PATTERNS.some((pattern) => pattern.test(text))) {
    return {
      verdict: "sharing_only",
      confidence: 1,
      classification: null,
      modelVersion: "rule",
    };
  }
  return null;
};

/**
 * Only a confident blanket ban blocks Foundry. Anything else that leans
 * restrictive asks the user to confirm they have permission.
 */
export const restrictionFor = (
  result: LicenseResult,
  text: string,
): EditRestriction | null => {
  const { verdict, confidence, classification } = result;
  if (classification && classification.appliesToThisMod < APPLIES_THRESHOLD) {
    return null;
  }
  const excerpt =
    text.length > EXCERPT_LENGTH
      ? `${text.slice(0, EXCERPT_LENGTH).trimEnd()}…`
      : text;
  if (
    verdict === "forbidden" &&
    confidence >= BLOCK_THRESHOLD &&
    (classification?.blanketEditBan ?? 0) >= BLOCK_THRESHOLD
  ) {
    return { level: "forbidden", excerpt };
  }
  if (
    verdict === "forbidden" ||
    verdict === "partially_forbidden" ||
    verdict === "ask_first"
  ) {
    return { level: "permission", excerpt };
  }
  return null;
};

const QUESTIONS = {
  local_edit: {
    type: "choice",
    instructions:
      "This is the license text a mod author wrote for a video game mod. A mod manager offers tools that let a user edit the mod privately on their own computer (recolor it, swap or tweak its files, merge it with other mods) without ever sharing the result. What does the license say about that private, unshared editing?",
    criteria: {
      allowed:
        "Explicitly permits modifying or editing the mod for personal or private use",
      forbidden:
        "Forbids modifying or editing the mod in general, with no exception for private use (for example 'do not edit my mod')",
      partially_forbidden:
        "Forbids editing some parts or some kinds of edits but allows others (for example 'recolors only', 'not my outfit mods')",
      ask_first:
        "Requires users to ask the author for permission before modifying the mod, without limiting that to sharing",
      sharing_only:
        "Only restricts reuploading, redistributing, or publishing modified versions; says nothing against private edits",
      not_addressed:
        "Does not mention modifying, editing, or derivatives at all",
    },
  },
  blanket_edit_ban: {
    type: "noul",
    instructions:
      "The text tells people not to modify, edit, or alter the mod, and that statement is not limited to sharing, reuploading, or publishing.",
  },
  applies_to_this_mod: {
    type: "noul",
    instructions:
      "Any restriction on editing in the text applies to the mod named in mod_name. Answer no when the text names this mod as one that may be edited.",
  },
};

const noulAnswerSchema = z.object({
  type: z.literal("noul"),
  noul: z.number(),
});

const jevResponseSchema = z.object({
  model: z.string(),
  answers: z.object({
    local_edit: z.object({
      type: z.literal("choice"),
      choice: z.enum(licenseVerdicts),
      confidence: z.number(),
      probabilities: z.record(z.string(), z.number()),
    }),
    blanket_edit_ban: noulAnswerSchema,
    applies_to_this_mod: noulAnswerSchema,
  }),
});

let jevPausedUntil = 0;

/**
 * Classifies with Jev, or returns null while Jev is paused after a failure,
 * so an outage costs the sync one timeout instead of one per mod.
 */
export const classifyWithJev = async (
  apiKey: string,
  { modName, text, checklist }: LicenseInput,
  signal?: AbortSignal,
): Promise<LicenseResult | null> => {
  if (Date.now() < jevPausedUntil) return null;
  try {
    return await requestJev(apiKey, { modName, text, checklist }, signal);
  } catch (error) {
    signal?.throwIfAborted();
    jevPausedUntil = Date.now() + JEV_COOLDOWN_MS;
    throw error;
  }
};

const requestJev = async (
  apiKey: string,
  { modName, text, checklist }: LicenseInput,
  signal?: AbortSignal,
): Promise<LicenseResult> => {
  const timeout = AbortSignal.timeout(JEV_TIMEOUT_MS);
  const response = await fetch(JEV_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: JEV_MODEL,
      state: { mod_name: modName, license_text: text, checklist },
      questions: QUESTIONS,
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    throw new ProviderError(`Jev returned HTTP ${response.status}`);
  }
  const { model, answers } = jevResponseSchema.parse(await response.json());
  return {
    verdict: answers.local_edit.choice,
    confidence: answers.local_edit.confidence,
    classification: {
      probabilities: answers.local_edit.probabilities,
      blanketEditBan: answers.blanket_edit_ban.noul,
      appliesToThisMod: answers.applies_to_this_mod.noul,
    },
    modelVersion: model,
  };
};
