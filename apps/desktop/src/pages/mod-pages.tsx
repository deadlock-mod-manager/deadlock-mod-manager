import { useHasOpened } from "@deadlock-mods/ui/hooks/use-has-opened";
import { Activity } from "react";
import GetMods from "./mods";
import MyMods from "./my-mods";

export const ModPages = ({ page }: { page: "store" | "library" }) => {
  const inStore = page === "store";
  const visitedStore = useHasOpened(inStore);
  const visitedLibrary = useHasOpened(!inStore);

  return (
    <>
      {visitedLibrary && (
        <Activity mode={inStore ? "hidden" : "visible"}>
          <MyMods />
        </Activity>
      )}
      {visitedStore && (
        <Activity mode={inStore ? "visible" : "hidden"}>
          <GetMods />
        </Activity>
      )}
    </>
  );
};
