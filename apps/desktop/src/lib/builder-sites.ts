import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { z } from "zod";
import type { BuilderGrant } from "@/types/generated/BuilderGrant";
import type { BuilderSite } from "@/types/generated/BuilderSite";

export const builderGrantsSchema = z
  .array(z.object({ id: z.string(), origins: z.array(z.string()) }))
  .catch([]);

export const hasBuilderGrant = (grants: BuilderGrant[], site: BuilderSite) =>
  grants.some(
    (grant) =>
      grant.id === site.id &&
      grant.origins.length === site.origins.length &&
      grant.origins.every((origin, i) => origin === site.origins[i]),
  );

export const matchesBuilderEntry = (
  site: BuilderSite,
  entry: Pick<SourceDirectoryEntryDto, "sourceId" | "origin">,
) => site.id === entry.sourceId && site.origins.includes(entry.origin);
