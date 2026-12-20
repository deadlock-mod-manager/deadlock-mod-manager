import { useHasOpened } from "@deadlock-mods/ui/hooks/use-has-opened";
import { Activity, useCallback, useState } from "react";
import { NukeReinstallDialog } from "@/components/my-mods/nuke-reinstall-dialog";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";
import GetMods from "./mods";
import MyMods from "./my-mods";

export const ModPages = ({ page }: { page: "store" | "library" }) => {
  const inStore = page === "store";
  const visitedStore = useHasOpened(inStore);
  const visitedLibrary = useHasOpened(!inStore);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const [reinstallProfile, setReinstallProfile] = useState<ProfileId | null>(
    null,
  );
  const openReinstall = useCallback(
    () => setReinstallProfile(profileId),
    [profileId],
  );
  if (reinstallProfile !== null && reinstallProfile !== profileId) {
    setReinstallProfile(null);
  }

  return (
    <>
      {visitedLibrary && (
        <Activity mode={inStore ? "hidden" : "visible"}>
          <MyMods onOpenReinstall={openReinstall} />
        </Activity>
      )}
      {reinstallProfile !== null && (
        <NukeReinstallDialog
          open={!inStore}
          onOpenChange={(open) => {
            if (!open) setReinstallProfile(null);
          }}
        />
      )}
      {visitedStore && (
        <Activity mode={inStore ? "visible" : "hidden"}>
          <GetMods />
        </Activity>
      )}
    </>
  );
};
