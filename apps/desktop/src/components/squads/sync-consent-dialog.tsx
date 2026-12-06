import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowSquareOutIcon,
  ClockIcon,
  IdentificationCardIcon,
  ShieldCheckIcon,
  TShirtIcon,
  UserIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

type SyncConsentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  onConfirm: () => void;
};

const OPERATOR_SEES = [
  { key: "steamId", Icon: IdentificationCardIcon },
  { key: "skins", Icon: TShirtIcon },
  { key: "squads", Icon: UsersThreeIcon },
  { key: "name", Icon: UserIcon },
  { key: "activity", Icon: ClockIcon },
] as const;

export const SyncConsentDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  onConfirm,
}: SyncConsentDialogProps) => {
  const { t } = useTranslation();

  return (
    <SquadPromptDialog
      description={t("squads.redesign.f.consent.description")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            onClick={() => onOpenChange(false)}
            variant='ghost'>
            {t("squads.redesign.f.consent.cancel")}
          </Button>
          <Button
            className={PROMPT_PRIMARY_BUTTON}
            icon={<ArrowSquareOutIcon />}
            onClick={onConfirm}>
            {t("squads.redesign.f.consent.continue")}
          </Button>
        </>
      }
      icon={<ShieldCheckIcon />}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.redesign.f.consent.title", {
        host: new URL(serverOrigin).host,
      })}>
      <ul className='flex flex-col gap-2 text-[13px] leading-[1.45]'>
        {OPERATOR_SEES.map(({ key, Icon }) => (
          <li className='flex items-start gap-2.5' key={key}>
            <Icon aria-hidden className='size-[15px] shrink-0 text-primary' />
            {t(`squads.redesign.f.consent.${key}`)}
          </li>
        ))}
      </ul>
    </SquadPromptDialog>
  );
};
