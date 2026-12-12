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
import { SquadsCard } from "./squads-card";
import { SquadsStateButton } from "./squads-state-button";
import { useSquadsSession } from "./squads-session-context";

type SquadListErrorProps = {
  kind: SquadErrorKind;
  onRetry: () => void;
  /** When the squads still shown were last loaded; the error then reads as out of date, not empty. */
  cachedAt?: number;
};

export const SquadListError = ({
  kind,
  onRetry,
  cachedAt,
}: SquadListErrorProps) => {
  const { t, i18n } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const login = useSyncLogin();
  const server = isDmmSquadsOrigin(serverOrigin) ? "builtIn" : "own";
  const host = new URL(serverOrigin).host;
  const retry = (
    <SquadsStateButton
      icon={<ArrowClockwiseIcon />}
      onClick={onRetry}
      variant='outline'>
      {t("squads.states.list.tryAgain")}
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
            {t("squads.states.list.sessionEnded.signIn")}
          </SquadsStateButton>
        }
        body={t(`squads.states.list.sessionEnded.${server}`, { host })}
        icon={<KeyIcon />}
        title={t("squads.states.list.sessionEnded.title")}
      />
    );
  }
  if (kind === "forbidden") {
    return (
      <SquadListNotAllowed
        body={t(`squads.states.list.notAllowed.${server}`, { host })}
      />
    );
  }
  if (kind === "unavailable" && cachedAt !== undefined) {
    return (
      <SquadsBanner
        action={retry}
        body={t("squads.states.list.stale.body", {
          time: new Date(cachedAt).toLocaleTimeString(i18n.language, {
            timeStyle: "short",
          }),
        })}
        icon={<CloudSlashIcon />}
        title={t("squads.states.list.stale.title")}
      />
    );
  }
  const copy =
    kind === "notFound"
      ? "squads.states.list.notFound"
      : "squads.states.list.failed";

  return (
    <SquadsCard className='items-center' padding='regular' role='alert' stacked>
      <WarningCircleIcon
        aria-hidden
        className='size-7 text-[rgb(var(--squad-danger))]'
      />
      <p className='font-bold text-[15px] leading-[1.2]'>
        {t(`${copy}.title`)}
      </p>
      <p className='w-full max-w-[300px] text-muted-foreground text-xs leading-[1.45]'>
        {t(`${copy}.${server}`, { host })}
      </p>
      {retry}
    </SquadsCard>
  );
};
