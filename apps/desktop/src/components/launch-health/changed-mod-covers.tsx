import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { LocalMod } from "@/types/mods";

/** The covers of the mods that changed before the crash, in a toast's icon slot. */
export const ChangedModCovers = ({ mods }: { mods: LocalMod[] }) =>
  mods.length === 1 ? (
    <ModToastCover mod={mods[0]} on={1} outcome='warning' />
  ) : (
    <ModToastCovers mods={mods} on={() => 1} outcome='warning' />
  );
