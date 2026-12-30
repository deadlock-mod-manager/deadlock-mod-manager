import { SquadReceptionRenderer } from "@/components/squads/squad-reception-renderer";
import { usePublishGameStatus } from "@/lib/squads/use-publish-game-status";
import { usePublishLoadout } from "@/lib/squads/use-publish-loadout";
import { usePublishMains } from "@/lib/squads/use-publish-mains";
import { usePublishSharing } from "@/lib/squads/use-publish-sharing";
import { useDmmSquadsLoginSync } from "@/lib/squads/use-friends";
import { useReportPickUses } from "@/lib/squads/use-report-pick-uses";
import { SuggestToSquadHost } from "./suggest-to-squad-host";

/**
 * Squads' background work and the dialogs it opens. Mounted inside the dialog
 * providers the install path needs.
 */
export const SquadsRuntime = () => {
  usePublishLoadout();
  usePublishGameStatus();
  usePublishMains();
  usePublishSharing();
  useDmmSquadsLoginSync();
  useReportPickUses();

  return (
    <>
      <SquadReceptionRenderer />
      <SuggestToSquadHost />
    </>
  );
};
