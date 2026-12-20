import { Button } from "@deadlock-mods/ui/components/button";
import { LinkBreakIcon, LinkIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { AccountLinkAction } from "@/components/friends/account-link-action";
import AuthModal from "@/components/user/auth-modal";
import { useAuth } from "@/hooks/use-auth";
import { SquadsCard } from "./squads-card";
import { squadButtonVariants } from "./squad-button-variants";

/** Squads over the DMM API need a DMM sign-in with a linked Steam account. */
export const DmmConnect = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  if (!isAuthenticated) {
    return (
      <div className='flex max-w-prose flex-col items-start gap-3'>
        <p className='text-muted-foreground text-sm'>
          {t("squads.dmm.connectDescription")}
        </p>
        <AuthModal prominent />
      </div>
    );
  }

  return (
    <SquadsCard padding='regular' stacked>
      <div className='flex items-start gap-3'>
        <span
          aria-hidden
          className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[rgb(var(--squad-warning)/0.094)] text-[rgb(var(--squad-warning))]'>
          <LinkBreakIcon className='size-5' />
        </span>
        <div className='flex min-w-0 flex-col gap-1'>
          <p className='font-bold text-[15px] leading-[1.21]'>
            {t("squads.states.dmm.noSteam.title")}
          </p>
          <p className='text-[13px] text-muted-foreground leading-[1.45]'>
            {t("squads.states.dmm.noSteam.body")}
          </p>
        </div>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <AccountLinkAction
          className={squadButtonVariants({
            size: "prompt",
            variant: "primary",
          })}
          icon={<LinkIcon />}
          label={t("squads.states.dmm.noSteam.action")}
          provider='steam'
          variant='default'
        />
        <Button
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          onClick={() => navigate(-1)}
          variant='outline'>
          {t("squads.states.dmm.noSteam.notNow")}
        </Button>
      </div>
    </SquadsCard>
  );
};
