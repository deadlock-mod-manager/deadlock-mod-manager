import { DeadlockHeroes, DeadlockHeroesByAlias } from "../constants";
import { isSingleWordDisplayName, normalizeHeroKey } from "./normalize";
import type { HeroDefinitions } from "./types";

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const tokenPattern = (pattern: string): RegExp =>
  new RegExp(`(?:^|[^a-z0-9])${pattern}(?:$|[^a-z0-9])`, "i");

const word = (value: string): RegExp => tokenPattern(escapeRegex(value));

const phrase = (...parts: string[]): RegExp =>
  tokenPattern(parts.map(escapeRegex).join("[^a-z0-9]+"));

export const buildKnownAliases = (
  definitions: HeroDefinitions,
): Map<string, DeadlockHeroes> => {
  const knownAliases = new Map<string, DeadlockHeroes>();

  for (const hero of Object.values(DeadlockHeroes)) {
    const definition = definitions[hero];
    const aliasValues = [
      hero,
      DeadlockHeroesByAlias[hero],
      ...(definition.aliases ?? []),
    ];

    for (const alias of aliasValues) {
      knownAliases.set(normalizeHeroKey(alias), hero);
    }
  }

  return knownAliases;
};

const ALNUM_TOKEN_REGEX = /^[a-z0-9]+$/;

interface HeroPhraseRule {
  parts: string[];
  heroIndex: number;
}

interface HeroSnippetRule {
  pattern: RegExp;
  heroIndex: number;
}

export interface HeroGuessMatcher {
  heroes: DeadlockHeroes[];
  wordToHeroIndex: Map<string, number>;
  phrasesByFirstWord: Map<string, HeroPhraseRule[]>;
  snippets: HeroSnippetRule[];
}

export const buildHeroGuessMatcher = (
  definitions: HeroDefinitions,
): HeroGuessMatcher => {
  const heroes = Object.values(DeadlockHeroes);
  const wordToHeroIndex = new Map<string, number>();
  const phrasesByFirstWord = new Map<string, HeroPhraseRule[]>();
  const snippets: HeroSnippetRule[] = [];

  for (let heroIndex = 0; heroIndex < heroes.length; heroIndex++) {
    const hero = heroes[heroIndex];
    const definition = definitions[hero];
    const seenWords = new Set<string>();

    const addWord = (token: string) => {
      const normalizedToken = normalizeHeroKey(token);
      if (normalizedToken.length === 0 || seenWords.has(normalizedToken)) {
        return;
      }
      seenWords.add(normalizedToken);
      if (ALNUM_TOKEN_REGEX.test(normalizedToken)) {
        if (!wordToHeroIndex.has(normalizedToken)) {
          wordToHeroIndex.set(normalizedToken, heroIndex);
        }
      } else {
        snippets.push({ pattern: word(normalizedToken), heroIndex });
      }
    };

    const addPhrase = (parts: readonly string[]) => {
      const lowerParts = parts.map((part) => part.toLowerCase());
      if (
        lowerParts.length > 0 &&
        lowerParts.every((part) => ALNUM_TOKEN_REGEX.test(part))
      ) {
        if (lowerParts.length === 1) {
          addWord(lowerParts[0]);
          return;
        }
        const list = phrasesByFirstWord.get(lowerParts[0]) ?? [];
        list.push({ parts: lowerParts, heroIndex });
        phrasesByFirstWord.set(lowerParts[0], list);
      } else {
        snippets.push({ pattern: phrase(...parts), heroIndex });
      }
    };

    if (isSingleWordDisplayName(hero)) {
      addWord(hero);
    }

    for (const token of definition.fuzzyTokens ?? []) {
      addWord(token);
    }

    for (const alias of definition.aliases ?? []) {
      const aliasParts = normalizeHeroKey(alias).split(" ");
      if (aliasParts.length === 1) {
        addWord(aliasParts[0]);
      }
    }

    for (const phraseParts of definition.phrases ?? []) {
      addPhrase(phraseParts);
    }

    for (const alias of definition.aliases ?? []) {
      const aliasParts = normalizeHeroKey(alias).split(" ");
      if (aliasParts.length > 1) {
        addPhrase(aliasParts);
      }
    }

    for (const snippet of definition.regexSnippets ?? []) {
      snippets.push({ pattern: tokenPattern(snippet), heroIndex });
    }
  }

  return { heroes, wordToHeroIndex, phrasesByFirstWord, snippets };
};
