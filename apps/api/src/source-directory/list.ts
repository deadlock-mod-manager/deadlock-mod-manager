import type { ListedSourceDirectoryEntry } from "@deadlock-mods/database";
import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";

type ListedEntry = Pick<
  ListedSourceDirectoryEntry,
  keyof SourceDirectoryEntryDto | "kind"
>;

export const publicDirectory = (listed: ListedEntry[]) => {
  const builders: SourceDirectoryEntryDto[] = [];
  const entries: SourceDirectoryEntryDto[] = [];
  for (const entry of listed) {
    if (!entry.sourceId || !entry.name) continue;
    if (entry.kind === "builder" && entry.reviewState !== "approved") continue;
    const target = entry.kind === "builder" ? builders : entries;
    target.push({
      id: entry.id,
      descriptorUrl: entry.descriptorUrl,
      origin: entry.origin,
      sourceId: entry.sourceId,
      name: entry.name,
      description: entry.description,
      iconUrl: entry.iconUrl,
      homepageUrl: entry.homepageUrl,
      modCount: entry.modCount,
      contentTypes: entry.contentTypes,
      previewImageUrls: entry.previewImageUrls,
      lastCatalogChangeAt: entry.lastCatalogChangeAt?.toISOString() ?? null,
      addCount: entry.addCount,
      reviewState: entry.reviewState,
    });
  }
  return { entries, builders };
};
