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
import { SquadDialogActions } from "./squad-dialog-actions";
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
      description={t("squads.states.consent.description")}
      footer={
        <SquadDialogActions
          actionIcon={<ArrowSquareOutIcon />}
          actionLabel={t("squads.states.consent.continue")}
          cancelLabel={t("squads.states.consent.cancel")}
          onAction={onConfirm}
          onCancel={() => onOpenChange(false)}
        />
      }
      icon={<ShieldCheckIcon />}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.states.consent.title", {
        host: new URL(serverOrigin).host,
      })}>
      <ul className='flex flex-col gap-2 text-[13px] leading-[1.45]'>
        {OPERATOR_SEES.map(({ key, Icon }) => (
          <li className='flex items-start gap-2.5' key={key}>
            <Icon aria-hidden className='size-[15px] shrink-0 text-primary' />
            {t(`squads.states.consent.${key}`)}
          </li>
        ))}
      </ul>
    </SquadPromptDialog>
  );
};
