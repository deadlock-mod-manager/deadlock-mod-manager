import type { CONTENT_TYPES } from "@deadlock-mods/shared";
import type { SOURCE_DIRECTORY_SORTS } from "./constants";

export type SourceDirectorySort = (typeof SOURCE_DIRECTORY_SORTS)[number];

export type TaxonomyContentType = (typeof CONTENT_TYPES)[number];
