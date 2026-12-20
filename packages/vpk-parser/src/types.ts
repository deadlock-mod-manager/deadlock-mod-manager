export type { VpkEntry } from "./generated/VpkEntry";
export type { VpkFingerprint } from "./generated/VpkFingerprint";
export type { VpkHeader } from "./generated/VpkHeader";
export type { VpkInfo } from "./generated/VpkInfo";
export type { VpkParsed } from "./generated/VpkParsed";
export type { VpkParseOptions } from "./generated/VpkParseOptions";

export interface VpkParseOptionsInput {
  includeFullFileHash?: boolean;
  includeMerkle?: boolean;
  filePath?: string;
  lastModified?: Date;
  includeEntries?: boolean;
  /**
   * Rejects a VPK whose header declares a directory tree longer than this many
   * bytes, before the tree is read. Omit for no limit.
   */
  maxDirectoryBytes?: number;
}
