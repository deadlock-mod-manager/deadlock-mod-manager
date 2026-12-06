import { Button } from "@deadlock-mods/ui/components/button";
import { LinkBreakIcon, SignInIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import AuthModal from "@/components/user/auth-modal";
import { useAuth } from "@/hooks/use-auth";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { useSyncLogin } from "@/lib/sync/use-sync-auth";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import {
  PROMPT_OUTLINE_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";

/** Squads over the DMM API need a DMM sign-in with a linked Steam account. */
export const DmmConnect = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAuthenticated, logout } = useAuth();
  const login = useSyncLogin();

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
    <section className={SQUADS_CARD_CLASS}>
      <div className='flex items-start gap-3'>
        <span
          aria-hidden
          className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-[#E3B35A]/[0.094] text-[#E3B35A]'>
          <LinkBreakIcon className='size-5' />
        </span>
        <div className='flex min-w-0 flex-col gap-1'>
          <p className='font-bold text-[15px] leading-[1.21]'>
            {t("squads.redesign.f.dmm.noSteam.title")}
          </p>
          <p className='text-[13px] text-muted-foreground leading-[1.45]'>
            {t("squads.redesign.f.dmm.noSteam.body")}
          </p>
        </div>
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Button
          className={PROMPT_PRIMARY_BUTTON}
          disabled={login.isPending}
          icon={<SignInIcon />}
          onClick={() =>
            void logout().then(() => login.mutate(dmmSquadsOrigin()))
          }>
          {t("squads.redesign.f.dmm.noSteam.action")}
        </Button>
        <Button
          className={PROMPT_OUTLINE_BUTTON}
          onClick={() => navigate(-1)}
          variant='outline'>
          {t("squads.redesign.f.dmm.noSteam.notNow")}
        </Button>
      </div>
    </section>
  );
};
