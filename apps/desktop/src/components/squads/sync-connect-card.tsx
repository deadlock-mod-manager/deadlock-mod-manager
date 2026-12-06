import { Button } from "@deadlock-mods/ui/components/button";
import {
  EnvelopeSimpleIcon,
  HardDrivesIcon,
  SignInIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import {
  PROMPT_OUTLINE_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";

type SyncConnectCardProps = {
  host: string;
  online: boolean;
  joining: boolean;
  signInDisabled: boolean;
  changingServer: boolean;
  onSignIn: () => void;
  onChangeServer: () => void;
};

export const SyncConnectCard = ({
  host,
  online,
  joining,
  signInDisabled,
  changingServer,
  onSignIn,
  onChangeServer,
}: SyncConnectCardProps) => {
  const { t } = useTranslation();

  return (
    <section className={SQUADS_CARD_CLASS}>
      <div className='flex items-center gap-2.5'>
        <span
          aria-hidden
          className='flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-white/[0.039]'>
          <HardDrivesIcon className='size-[18px]' />
        </span>
        <div className='flex min-w-0 flex-col gap-px'>
          <p className='truncate font-bold font-mono text-[15px] leading-[1.21]'>
            {host}
          </p>
          <p className='flex items-center gap-1.5 text-muted-foreground text-xs leading-[1.21]'>
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                online ? "bg-[#7DD3A0]" : "bg-muted-foreground/60",
              )}
            />
            {t(
              online
                ? "squads.redesign.f.connect.online"
                : "squads.redesign.f.connect.checking",
            )}
          </p>
        </div>
      </div>
      <p className='text-[13px] text-muted-foreground leading-[1.45]'>
        {t("squads.redesign.f.connect.body")}
      </p>
      {joining && (
        <p className='flex items-start gap-2.5 rounded-[10px] bg-[#6FA8F5]/[0.07] px-3 py-2.5 text-[#C6DBF8] text-xs leading-[1.45]'>
          <EnvelopeSimpleIcon
            aria-hidden
            className='size-[15px] shrink-0 text-[#9CC3F7]'
          />
          {t("squads.redesign.f.connect.joinAfterSignIn")}
        </p>
      )}
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          className={PROMPT_PRIMARY_BUTTON}
          disabled={signInDisabled}
          icon={<SignInIcon />}
          onClick={onSignIn}>
          {t("squads.redesign.f.connect.signIn")}
        </Button>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          disabled={changingServer}
          onClick={onChangeServer}
          variant='outline'>
          {t("squads.redesign.f.connect.changeServer")}
        </Button>
      </div>
      <p className='text-[#A39C90] text-xs leading-[1.21]'>
        {t("squads.redesign.f.connect.oneServerRule")}
      </p>
    </section>
  );
};
