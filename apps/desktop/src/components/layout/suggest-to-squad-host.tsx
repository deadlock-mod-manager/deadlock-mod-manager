import { SuggestToSquadDialog } from "@/components/squads/suggest-to-squad-dialog";
import { useSuggestToSquadDialog } from "@/lib/squads/suggest-to-squad-dialog";

export const SuggestToSquadHost = () => {
  const mod = useSuggestToSquadDialog((state) => state.mod);
  const isOpen = useSuggestToSquadDialog((state) => state.isOpen);
  const close = useSuggestToSquadDialog((state) => state.close);
  if (!mod) return null;

  return (
    <SuggestToSquadDialog
      key={mod.remoteId}
      mod={mod}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      open={isOpen}
    />
  );
};
