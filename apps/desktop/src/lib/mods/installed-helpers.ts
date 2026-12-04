import { type LocalMod, ModStatus } from "@/types/mods";
import { isNativeSourceMod } from "@/lib/mod-sources";
import { parseSubmissionSlug } from "./submission-ref";

export function isInstalledModWithVpks(
  mod: Pick<LocalMod, "status" | "installedVpks">,
): boolean {
  return (
    mod.status === ModStatus.Installed &&
    !!mod.installedVpks &&
    mod.installedVpks.length > 0
  );
}

/** Enable all leaves randomized groups to the launch roll and unanswered squad downloads to their question. */
export const enabledByEnableAll = (
  mod: Pick<LocalMod, "remoteId" | "status" | "downloadedForSquad">,
  rolled: ReadonlySet<string>,
): boolean =>
  mod.status === ModStatus.Downloaded &&
  !rolled.has(mod.remoteId) &&
  mod.downloadedForSquad !== true;

/** A squad download nobody accepted yet raises no question of its own, such as fonts or a performance config. */
export const isSquadDownload = (
  mods: readonly Pick<LocalMod, "remoteId" | "downloadedForSquad">[],
  remoteId: string,
): boolean =>
  mods.some(
    (mod) => mod.remoteId === remoteId && mod.downloadedForSquad === true,
  );

/** Local mods only exist on disk, so they can never be downloaded again. */
export function isLocalMod(mod: Pick<LocalMod, "remoteId">): boolean {
  return parseSubmissionSlug(mod.remoteId)?.provider === "local";
}

/** Unlike isLocalMod, also false for Foundry exports and files found on disk,
 *  whose ids aren't submission slugs. */
export function canDownloadAgain(mod: Pick<LocalMod, "remoteId">): boolean {
  return (
    parseSubmissionSlug(mod.remoteId)?.provider === "gamebanana" ||
    isNativeSourceMod(mod.remoteId)
  );
}
