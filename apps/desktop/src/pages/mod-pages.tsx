import { useHasOpened } from "@deadlock-mods/ui/hooks/use-has-opened";
import { Activity, useCallback, useState } from "react";
import { NukeReinstallDialog } from "@/components/my-mods/nuke-reinstall-dialog";
import { usePersistedStore } from "@/lib/store";
import GetMods from "./mods";
import MyMods from "./my-mods";

const Library = ({ visible }: { visible: boolean }) => {
  const [reinstallOpen, setReinstallOpen] = useState(false);
  const openedReinstall = useHasOpened(reinstallOpen);
  const openReinstall = useCallback(() => setReinstallOpen(true), []);

  return (
    <>
      <Activity mode={visible ? "visible" : "hidden"}>
        <MyMods onOpenReinstall={openReinstall} />
      </Activity>
      {openedReinstall && (
        <NukeReinstallDialog
          open={visible && reinstallOpen}
          onOpenChange={setReinstallOpen}
        />
      )}
    </>
  );
};

export const ModPages = ({ page }: { page: "store" | "library" }) => {
  const inStore = page === "store";
  const visitedStore = useHasOpened(inStore);
  const visitedLibrary = useHasOpened(!inStore);
  const profileId = usePersistedStore((state) => state.activeProfileId);

  return (
    <>
      {visitedLibrary && <Library key={profileId} visible={!inStore} />}
      {visitedStore && (
        <Activity mode={inStore ? "visible" : "hidden"}>
          <GetMods />
        </Activity>
      )}
    </>
  );
};
