import { useHasOpened } from "@deadlock-mods/ui/hooks/use-has-opened";
import { Activity, useState } from "react";
import type { LibraryBatchUpdate } from "@/components/my-mods/library/library-types";
import { usePersistedStore } from "@/lib/store";
import GetMods from "./mods";
import MyMods from "./my-mods";

const Library = ({ visible }: { visible: boolean }) => {
  const [batchUpdate, setBatchUpdate] = useState<LibraryBatchUpdate | null>(
    null,
  );

  // A pending VPK choice can reuse the backup from this Library visit only.
  if (!visible && batchUpdate) setBatchUpdate(null);

  return (
    <Activity mode={visible ? "visible" : "hidden"}>
      <MyMods batchUpdate={batchUpdate} setBatchUpdate={setBatchUpdate} />
    </Activity>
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
