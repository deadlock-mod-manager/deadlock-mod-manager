import type { DeadlockHeroes } from "../constants";
import { HERO_DEFINITIONS, SKINS_SUPER_CATEGORY } from "./constants";
import { normalizeHeroKey } from "./normalize";
import {
  buildHeroGuessMatcher,
  buildKnownAliases,
  type HeroGuessMatcher,
} from "./patterns";
import type { HeroDefinitions, SkinCategoryPath } from "./types";

const isAsciiAlnum = (code: number): boolean =>
  (code >= 97 && code <= 122) || (code >= 48 && code <= 57);

const tokenizeAlnum = (lower: string): string[] => {
  const tokens: string[] = [];
  let start = -1;
  for (let i = 0; i < lower.length; i++) {
    if (isAsciiAlnum(lower.charCodeAt(i))) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      tokens.push(lower.slice(start, i));
      start = -1;
    }
  }
  if (start !== -1) {
    tokens.push(lower.slice(start));
  }
  return tokens;
};

export class HeroRegistry {
  private readonly knownAliases: Map<string, DeadlockHeroes>;
  private readonly matcher: HeroGuessMatcher;

  private constructor(definitions: HeroDefinitions) {
    this.knownAliases = buildKnownAliases(definitions);
    this.matcher = buildHeroGuessMatcher(definitions);
  }

  static readonly instance = new HeroRegistry(HERO_DEFINITIONS);

  normalize(value: string | null | undefined): DeadlockHeroes | null {
    if (!value) return null;
    return this.knownAliases.get(normalizeHeroKey(value)) ?? null;
  }

  guess(value: string): DeadlockHeroes | null {
    const exactHero = this.normalize(value);
    if (exactHero) return exactHero;

    const normalizedValue = value.toLowerCase();
    const tokens = tokenizeAlnum(normalizedValue);
    const { heroes, wordToHeroIndex, phrasesByFirstWord, snippets } =
      this.matcher;

    let bestIndex = heroes.length;

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const wordMatch = wordToHeroIndex.get(token);
      if (wordMatch !== undefined && wordMatch < bestIndex) {
        bestIndex = wordMatch;
      }

      const phraseRules = phrasesByFirstWord.get(token);
      if (phraseRules) {
        for (const rule of phraseRules) {
          if (rule.heroIndex >= bestIndex) continue;
          const parts = rule.parts;
          if (i + parts.length > tokens.length) continue;
          let matched = true;
          for (let j = 1; j < parts.length; j++) {
            if (tokens[i + j] !== parts[j]) {
              matched = false;
              break;
            }
          }
          if (matched) {
            bestIndex = rule.heroIndex;
          }
        }
      }
    }

    for (const snippet of snippets) {
      if (snippet.heroIndex >= bestIndex) break;
      if (snippet.pattern.test(normalizedValue)) {
        bestIndex = snippet.heroIndex;
        break;
      }
    }

    return bestIndex < heroes.length ? heroes[bestIndex] : null;
  }

  resolveFromSkinCategory(
    path: SkinCategoryPath,
    modName: string,
  ): DeadlockHeroes | null {
    return this.heroFromCategoryPath(path) ?? this.guess(modName);
  }

  // Skins nest as Skins > hero > style (e.g. Faithful/Vanilla+), so the hero is
  // the category or its parent. Profiles omit the root; no other root has
  // hero-named children, so a parent naming a hero is enough on its own.
  private heroFromCategoryPath({
    root,
    parent,
    category,
  }: SkinCategoryPath): DeadlockHeroes | null {
    if (root && root !== SKINS_SUPER_CATEGORY) return null;
    const isSkin =
      root === SKINS_SUPER_CATEGORY || parent === SKINS_SUPER_CATEGORY;
    return (isSkin ? this.normalize(category) : null) ?? this.normalize(parent);
  }
}

export const heroRegistry = HeroRegistry.instance;
