import { type ModDto, pickRemoteIdSchema } from "@deadlock-mods/shared";
import { CATALOG_QUERY_DEFAULTS } from "@/lib/gamebanana-catalog";
import { parseGameBananaReference } from "@/lib/mod-interchange";
import type { CatalogQuery } from "@/types/generated/CatalogQuery";

export const PICK_SEARCH_LIMIT = 8;
const MIN_SEARCH_LENGTH = 2;

export type PickQuery =
  | { kind: "reference"; remoteId: string }
  | { kind: "search"; text: string }
  | { kind: "empty" };

export const parsePickQuery = (input: string): PickQuery => {
  const remoteId = parseGameBananaReference(input);
  if (remoteId !== null) return { kind: "reference", remoteId };
  const text = input.trim();
  return text.length >= MIN_SEARCH_LENGTH
    ? { kind: "search", text }
    : { kind: "empty" };
};

export const pickSearchQuery = (
  text: string,
  hideNsfw: boolean,
): CatalogQuery => ({
  ...CATALOG_QUERY_DEFAULTS,
  search: text,
  hideNsfw,
  pageSize: PICK_SEARCH_LIMIT,
});

/** Catalog rows a pick can point at: GameBanana mods and sounds that can be installed. */
export const pickableResults = <
  T extends Pick<ModDto, "remoteId" | "downloadable">,
>(
  items: readonly T[],
): T[] =>
  items
    .filter(
      (mod) =>
        mod.downloadable && pickRemoteIdSchema.safeParse(mod.remoteId).success,
    )
    .slice(0, PICK_SEARCH_LIMIT);

/** A chosen search result wins over what the typed text parses to. */
export const pickRemoteId = (
  input: string,
  chosenRemoteId: string | null,
): string | null => {
  if (chosenRemoteId !== null) return chosenRemoteId;
  const query = parsePickQuery(input);
  return query.kind === "reference" ? query.remoteId : null;
};
