import type { Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@deadlock-mods/ui/components/radio-group";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addSuggestedHeroes,
  EMPTY_ROSTER,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import { useSetSquadSharing } from "@/lib/squads/use-squads";
import { useSuggestedMainHeroes } from "@/lib/squads/use-suggested-main-heroes";
import { usePersistedStore } from "@/lib/store";
import { FirstUseMainHeroes } from "./first-use-main-heroes";

type FirstUseDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  squads: readonly Squad[];
  steamId: string;
};

type ShareAnswer = "share" | "keep";
type ReceiveAnswer = "auto" | "ask";

const isShareAnswer = (value: string): value is ShareAnswer =>
  value === "share" || value === "keep";
const isReceiveAnswer = (value: string): value is ReceiveAnswer =>
  value === "auto" || value === "ask";

/** Asked once, after the first squad: nothing is shared or applied by itself before the answer. */
export const FirstUseDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  squads,
  steamId,
}: FirstUseDialogProps) => {
  const { t } = useTranslation();
  const id = useId();
  const setShareSkins = usePersistedStore((state) => state.setShareSkins);
  const setReceptionDefault = usePersistedStore(
    (state) => state.setReceptionDefault,
  );
  const setSharing = useSetSquadSharing(serverOrigin);
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const offerMains = mainHeroes.length === 0;
  const suggestion = useSuggestedMainHeroes(steamId, open && offerMains);
  const [share, setShare] = useState<ShareAnswer | "">("");
  const [receive, setReceive] = useState<ReceiveAnswer | "">("");
  const [editedMains, setEditedMains] = useState<MainRoster | null>(null);
  const showMains = offerMains && suggestion.heroes.length > 0;
  const mains =
    editedMains ?? addSuggestedHeroes(EMPTY_ROSTER, suggestion.heroes);

  const save = () => {
    if (share === "" || receive === "") return;
    const sharesSkins = share === "share";
    setShareSkins(sharesSkins);
    setReceptionDefault(receive);
    if (showMains && mains.heroes.length > 0) {
      setMainHeroes(mains.heroes, mains.priorities);
    }
    for (const squad of squads) {
      const me = squad.members.find((member) => member.steamId === steamId);
      if (me && me.sharesSkins !== sharesSkins) {
        setSharing.mutate({ squadId: squad.id, sharesSkins });
      }
    }
    onOpenChange(false);
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='max-h-[90vh] overflow-y-auto'>
        <DialogHeader>
          <DialogTitle>{t("squads.firstUse.title")}</DialogTitle>
          <DialogDescription>
            {t("squads.firstUse.description")}
          </DialogDescription>
        </DialogHeader>
        <fieldset className='space-y-2'>
          <legend className='mb-2 font-bold text-sm'>
            {t("squads.firstUse.shareQuestion")}
          </legend>
          <RadioGroup
            onValueChange={(value) => {
              if (isShareAnswer(value)) setShare(value);
            }}
            value={share}>
            {(["share", "keep"] as const).map((option) => (
              <div className='flex items-center gap-2' key={option}>
                <RadioGroupItem id={`${id}-${option}`} value={option} />
                <Label htmlFor={`${id}-${option}`}>
                  {t(`squads.firstUse.share.${option}`)}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>
        <fieldset className='space-y-2'>
          <legend className='mb-2 font-bold text-sm'>
            {t("squads.firstUse.receiveQuestion")}
          </legend>
          <RadioGroup
            onValueChange={(value) => {
              if (isReceiveAnswer(value)) setReceive(value);
            }}
            value={receive}>
            {(["ask", "auto"] as const).map((option) => (
              <div className='flex items-center gap-2' key={option}>
                <RadioGroupItem id={`${id}-${option}`} value={option} />
                <Label htmlFor={`${id}-${option}`}>
                  {t(`squads.firstUse.receive.${option}`)}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>
        {showMains && (
          <FirstUseMainHeroes
            onChange={setEditedMains}
            steamId={steamId}
            value={mains}
          />
        )}
        <p className='text-muted-foreground text-xs'>
          {t("squads.firstUse.changeLater")}
        </p>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant='outline'>
            {t("squads.firstUse.later")}
          </Button>
          <Button disabled={share === "" || receive === ""} onClick={save}>
            {t("squads.firstUse.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
