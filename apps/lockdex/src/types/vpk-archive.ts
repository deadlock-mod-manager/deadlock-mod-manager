import type { ExtractionResult } from "./archive";

export interface ArchiveVpk {
  path: string;
  /** Path inside the archive */
  sourcePath: string;
}

export interface ExtractedVpks {
  vpks: ArchiveVpk[];
  errors: ExtractionResult["errors"];
}
