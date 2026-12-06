import {
  ArrowClockwiseIcon,
  CloudSlashIcon,
  KeyIcon,
  SignInIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { SquadErrorKind } from "@/lib/squads/squads-api";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { useSyncLogin } from "@/lib/sync/use-sync-auth";
import { SquadListNotAllowed } from "./squad-list-not-allowed";
import { SquadsBanner } from "./squads-banner";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import { SquadsStateButton } from "./squads-state-button";

type SquadListErrorProps = {
  kind: SquadErrorKind;
  onRetry: () => void;
  serverOrigin: string;
  /** Offered to copy when the server does not accept the account. */
  steamId?: string;
  /** When the squads still shown were last loaded; the error then reads as out of date, not empty. */
  cachedAt?: number;
};

export const SquadListError = ({
  kind,
  onRetry,
  serverOrigin,
  steamId,
  cachedAt,
}: SquadListErrorProps) => {
  const { t, i18n } = useTranslation();
  const login = useSyncLogin();
  const server = isDmmSquadsOrigin(serverOrigin) ? "builtIn" : "own";
  const host = new URL(serverOrigin).host;
  const retry = (
    <SquadsStateButton
      icon={<ArrowClockwiseIcon />}
      onClick={onRetry}
      variant='outline'>
      {t("squads.redesign.f.list.tryAgain")}
    </SquadsStateButton>
  );

  if (kind === "unauthorized") {
    return (
      <SquadsBanner
        action={
          <SquadsStateButton
            disabled={login.isPending}
            icon={<SignInIcon />}
            onClick={() => login.mutate(serverOrigin)}>
            {t("squads.redesign.f.list.sessionEnded.signIn")}
          </SquadsStateButton>
        }
        body={t(`squads.redesign.f.list.sessionEnded.${server}`, { host })}
        icon={<KeyIcon />}
        title={t("squads.redesign.f.list.sessionEnded.title")}
      />
    );
  }
  if (kind === "forbidden") {
    return (
      <SquadListNotAllowed
        body={t(`squads.redesign.f.list.notAllowed.${server}`, { host })}
        steamId={steamId}
      />
    );
  }
  if (kind === "unavailable" && cachedAt !== undefined) {
    return (
      <SquadsBanner
        action={retry}
        body={t("squads.redesign.f.list.stale.body", {
          time: new Date(cachedAt).toLocaleTimeString(i18n.language, {
            timeStyle: "short",
          }),
        })}
        icon={<CloudSlashIcon />}
        title={t("squads.redesign.f.list.stale.title")}
      />
    );
  }
  const copy =
    kind === "notFound"
      ? "squads.redesign.f.list.notFound"
      : "squads.redesign.f.list.failed";

  return (
    <section className={`${SQUADS_CARD_CLASS} items-center`} role='alert'>
      <WarningCircleIcon aria-hidden className='size-7 text-[#F87171]' />
      <p className='font-bold text-[15px] leading-[1.2]'>
        {t(`${copy}.title`)}
      </p>
      <p className='w-full max-w-[300px] text-muted-foreground text-xs leading-[1.45]'>
        {t(`${copy}.${server}`, { host })}
      </p>
      {retry}
    </section>
  );
};
