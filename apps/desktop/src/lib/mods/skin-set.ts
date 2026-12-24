import { RuntimeError } from "@deadlock-mods/common/client-errors";
import type { QueryClient } from "@tanstack/react-query";
import i18n from "@/lib/i18n";

const PREFIX = "local-skinset-";

export const skinSetModId = (id: string) => `${PREFIX}${id}`;
export const isSkinSet = (modId: string) => modId.startsWith(PREFIX);
export const skinSetBuildKey = (modId: string) => ["skin-set", "build", modId];

export function checkSkinSetRemoval(client: QueryClient, modId: string) {
  if (
    isSkinSet(modId) &&
    client.isMutating({ mutationKey: skinSetBuildKey(modId) })
  ) {
    throw new RuntimeError(i18n.t("skinSets.waitForBuild"));
  }
}
