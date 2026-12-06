import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { useModNames } from "@/lib/squads/use-mod-names";
import { usePersistedStore } from "@/lib/store";
import { activeSkinName, useSquadExceptions } from "./squad-exceptions-entries";
import { SquadExceptionsItem } from "./squad-exceptions-item";
import { SquadExceptionsSection } from "./squad-exceptions-section";

const PORTRAIT_CLASS = "h-[34px] w-[26px] rounded-[5px]";

export const SquadExceptions = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
  const { kept, refused, off } = useSquadExceptions(serverOrigin);
  const localMods = usePersistedStore((state) => state.localMods);
  const setKeepOwnSkin = usePersistedStore((state) => state.setKeepOwnSkin);
  const forget = usePersistedStore((state) => state.forgetFriendSkinDismissals);
  const setMemberReception = usePersistedStore(
    (state) => state.setMemberReception,
  );
  const modName = useModNames(refused.map((entry) => entry.remoteId));

  if (kept.length === 0 && refused.length === 0 && off.length === 0) {
    return (
      <p className='px-4 pt-3 text-muted-foreground text-sm'>
        {t("squads.redesign.c.exceptions.none")}
      </p>
    );
  }

  return (
    <>
      {kept.length > 0 && (
        <SquadExceptionsSection
          title={t("squads.redesign.c.exceptions.keptTitle")}>
          {kept.map((hero) => {
            const skin = activeSkinName(localMods, hero);
            return (
              <SquadExceptionsItem
                actionLabel={t("squads.redesign.c.exceptions.allowFriends")}
                detail={
                  skin
                    ? t("squads.redesign.c.exceptions.keptDetail", { skin })
                    : t("squads.redesign.c.exceptions.keptDetailNoSkin")
                }
                key={hero}
                name={hero}
                onAction={() => setKeepOwnSkin(hero, false)}
                visual={
                  <HeroIcon
                    className={PORTRAIT_CLASS}
                    hero={hero}
                    variant='card'
                  />
                }
              />
            );
          })}
        </SquadExceptionsSection>
      )}
      {refused.length > 0 && (
        <SquadExceptionsSection
          title={t("squads.redesign.c.exceptions.refusedTitle")}>
          {refused.map((entry) => {
            const mod =
              modName(entry.remoteId) ?? t("squads.member.unknownSkin");
            return (
              <SquadExceptionsItem
                actionLabel={t("squads.redesign.c.exceptions.allowAgain")}
                detail={
                  entry.memberName
                    ? t("squads.redesign.c.exceptions.refusedDetail", {
                        mod,
                        name: entry.memberName,
                      })
                    : mod
                }
                key={entry.key}
                name={entry.heroKey}
                onAction={() => forget([entry.key])}
                visual={
                  <HeroIcon
                    className={PORTRAIT_CLASS}
                    hero={entry.heroKey}
                    variant='card'
                  />
                }
              />
            );
          })}
        </SquadExceptionsSection>
      )}
      {off.length > 0 && (
        <SquadExceptionsSection
          title={t("squads.redesign.c.exceptions.offTitle")}>
          {off.map((friend) => (
            <SquadExceptionsItem
              actionLabel={t("squads.redesign.c.exceptions.backToAsk")}
              detail={t("squads.redesign.c.exceptions.offDetail")}
              key={friend.steamId}
              name={friend.name}
              onAction={() => {
                for (const squadId of friend.squadIds) {
                  setMemberReception(squadId, friend.steamId, "ask");
                }
              }}
              visual={
                <span
                  aria-hidden
                  className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1A18] font-bold text-[11px] leading-[14px]'>
                  {friend.name.charAt(0).toUpperCase()}
                </span>
              }
            />
          ))}
        </SquadExceptionsSection>
      )}
    </>
  );
};
