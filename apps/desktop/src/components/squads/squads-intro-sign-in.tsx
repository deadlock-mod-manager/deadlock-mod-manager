import { useTranslation } from "react-i18next";
import AuthModal from "@/components/user/auth-modal";
import { usePersistedStore } from "@/lib/store";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";

export const SquadsIntroSignIn = () => {
  const { t } = useTranslation();
  const setSyncServerUrl = usePersistedStore((state) => state.setSyncServerUrl);

  return (
    <AuthModal
      label={t("squads.redesign.a.intro.signIn")}
      onSignInStart={() => setSyncServerUrl(dmmSquadsOrigin())}
      className='h-[33px] px-3.5 font-semibold text-sm leading-[17px]'
      prominent
    />
  );
};
