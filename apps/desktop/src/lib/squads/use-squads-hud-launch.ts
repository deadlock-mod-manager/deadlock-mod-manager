import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useModProcessor } from "@/hooks/use-mod-processor";
import { useUnattendedModSwap } from "@/hooks/use-unattended-mod-swap";
import { loadOrderOf } from "@/lib/bisect/load-order";
import { ModCategory, SQUADS_HUD_LINK } from "@/lib/constants";
import logger from "@/lib/logger";
import { silentFileTree } from "@/lib/mods/silent-file-tree";
import {
  disableSquadsHud,
  enabledInManifest,
  purgeSquadsHud,
  recordPortraitHud,
  squadsHudsInLibrary,
  squadsHudWanted,
  usePortraitHudSession,
} from "@/lib/squads/squads-hud-library";
import { planSquadsHud, withLast } from "@/lib/squads/squads-hud";
import { usePersistedStore } from "@/lib/store";
import { getProfileVpkSnapshot, isGameRunning } from "@/lib/tauri-commands";
import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";
import type { LocalMod } from "@/types/mods";

const SQUADS_HUD_AUTHOR = "Deadlock Mod Manager";

/** Run right before the game starts, after every other launch step. */
export type FinishSquadsHud = () => Promise<void>;

const nothingToFinish: FinishSquadsHud = async () => undefined;

/** Moves the HUD to the end of the load order, where every other mod wins. */
const keepLast = async (profileFolder: string | null, id: string) => {
  const { manifest } = await getProfileVpkSnapshot(profileFolder);
  const wanted = withLast(loadOrderOf(manifest), id);
  if (!wanted) return;
  const state = usePersistedStore.getState();
  const vpksById = new Map(
    state.localMods.map((local) => [local.remoteId, local.installedVpks ?? []]),
  );
  const mappings = await invoke<Array<[string, string[]]>>(
    "reorder_mods_by_remote_id",
    {
      modOrderData: wanted.map((modId, index) => [
        modId,
        vpksById.get(modId) ?? [],
        index,
      ]),
      profileFolder,
    },
  );
  state.reorderMods(wanted);
  state.updateModVpksAfterReorder(mappings);
};

/**
 * Before a modded launch, builds or reuses the portrait HUD if wanted and
 * compatible with the installed game. Otherwise takes it out of the active
 * profile. The returned step runs just before the game starts and moves the
 * HUD last or turns it off if reordering fails. Failure to remove an unsafe
 * HUD stops the launch. Failure to add it only costs the icons.
 */
export const useSquadsHudLaunch = () => {
  const { t } = useTranslation();
  const { processMod } = useModProcessor();
  const { installMod } = useUnattendedModSwap({ refuseIfGameRunning: true });

  const enable = async (mod: LocalMod, profileFolder: string | null) => {
    const fileTree = await silentFileTree(mod).catch((error) => {
      logger.withError(error).warn("Could not read the Squads icon HUD");
      return null;
    });
    if (!fileTree) return;
    const state = usePersistedStore.getState();
    await installMod(
      mod,
      fileTree,
      { analyticsEntryPoint: "library", analyticsOperationKind: "enable" },
      { id: state.activeProfileId, folder: profileFolder },
    );
  };

  return async (profileFolder: string | null): Promise<FinishSquadsHud> => {
    // A failed probe still takes a stale HUD out; the backend refuses if the
    // game runs.
    const running = await isGameRunning().catch(() => null);
    if (running === true) return nothingToFinish;
    usePortraitHudSession.setState({ profileId: null });
    const state = usePersistedStore.getState();
    const wanted = squadsHudWanted(state);
    const [mod, ...extras] = squadsHudsInLibrary();
    for (const extra of extras) {
      await purgeSquadsHud(extra, profileFolder, state.activeProfileId);
    }
    const check =
      wanted && running === false
        ? await invoke<SquadsHudCheck>("check_squads_hud", {
            profileFolder,
            modId: mod?.remoteId ?? null,
          }).catch((error) => {
            logger.withError(error).warn("Could not check the Squads icon HUD");
            return null;
          })
        : null;
    const plan = planSquadsHud({
      wanted,
      check,
      inLibrary: !!mod,
      enabledInProfile: mod
        ? await enabledInManifest(profileFolder, mod.remoteId)
        : false,
    });

    if (plan.notice) toast.warning(t(`squads.advanced.iconHud.${plan.notice}`));
    for (const step of plan.steps) {
      const current = squadsHudsInLibrary()[0];
      if (step === "remove" && current) {
        await purgeSquadsHud(current, profileFolder, state.activeProfileId);
      } else if (step === "disable" && current) {
        await disableSquadsHud(current, profileFolder);
      } else if (step === "add") {
        const added = await processMod(
          {
            name: t("squads.advanced.iconHud.name"),
            author: SQUADS_HUD_AUTHOR,
            link: SQUADS_HUD_LINK,
            description: t("squads.advanced.iconHud.modDescription"),
          },
          ModCategory.HUD,
          { kind: "squadsHud" },
          { announce: false },
        ).catch((error) => {
          logger.withError(error).warn("Could not add the Squads icon HUD");
          return null;
        });
        if (!added) return nothingToFinish;
      } else if (step === "enable" && current) {
        await enable(current, profileFolder);
      }
    }
    if (check?.base !== "current") return nothingToFinish;

    let announced = false;
    return async () => {
      // Compatibility review can retry this step after mods have changed.
      usePortraitHudSession.setState({ profileId: null });
      const hud = squadsHudsInLibrary()[0];
      if (!hud || !(await enabledInManifest(profileFolder, hud.remoteId))) {
        return;
      }
      try {
        await keepLast(profileFolder, hud.remoteId);
      } catch (error) {
        logger
          .withError(error)
          .warn(
            "Could not load the Squads icon HUD last; it is off this launch",
          );
        await disableSquadsHud(hud, profileFolder);
        return;
      }
      const active = recordPortraitHud(state.activeProfileId, check.hudMods);
      if (active || announced) return;
      announced = true;
      const { mods, unmanaged } = check.hudMods;
      const { localMods } = usePersistedStore.getState();
      const names = [
        ...mods.map(
          (id) => localMods.find((local) => local.remoteId === id)?.name ?? id,
        ),
        ...unmanaged,
      ];
      toast.info(
        t("squads.advanced.iconHud.overridden", { mods: names.join(", ") }),
      );
    };
  };
};
