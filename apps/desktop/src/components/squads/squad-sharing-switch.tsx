import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { useTranslation } from "react-i18next";
import { SwitchStatus } from "@/components/settings/setting-row";
import { useSetSquadSharing } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";

type SquadSharingSwitchProps = {
  serverOrigin: string;
  squadId: string;
  /** Undefined while the user is not listed among the squad's members. */
  sharesSkins: boolean | undefined;
};

export const SquadSharingSwitch = ({
  serverOrigin,
  squadId,
  sharesSkins,
}: SquadSharingSwitchProps) => {
  const { t } = useTranslation();
  const setSharing = useSetSquadSharing(serverOrigin);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const id = `share-skins-${squadId}`;
  const pending =
    setSharing.isPending && setSharing.variables.squadId === squadId;
  // With the master switch off nothing is shared, whatever this squad's setting holds.
  const checked =
    shareSkins &&
    (pending ? setSharing.variables.sharesSkins : (sharesSkins ?? false));

  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm'>
      <div className='flex items-center gap-2'>
        <Label htmlFor={id}>{t("squads.squad.shareInThisSquad")}</Label>
        <Switch
          aria-label={t("squads.squad.shareInThisSquad")}
          checked={checked}
          disabled={!shareSkins || sharesSkins === undefined}
          id={id}
          onCheckedChange={(next) =>
            setSharing.mutate({ squadId, sharesSkins: next })
          }
        />
        <SwitchStatus checked={checked} htmlFor={id} />
      </div>
      {!shareSkins && (
        <p className='text-muted-foreground text-xs'>
          {t("squads.squad.shareMasterOff")}
        </p>
      )}
    </div>
  );
};
