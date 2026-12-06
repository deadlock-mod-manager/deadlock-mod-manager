import { UserPlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FriendsSheet } from "@/components/friends/friends-sheet";
import { useAuth } from "@/hooks/use-auth";
import {
  DEFAULT_FOUNDRY_SKINS,
  heroCardImage,
} from "@/lib/foundry-default-skins";
import { usePersistedStore } from "@/lib/store";
import { SQUADS_CARD_CLASS } from "./squads-card-class";
import { SquadsStateButton } from "./squads-state-button";

const PORTRAITS = 3;

const portraitHeroes = (mains: readonly string[]): string[] => {
  const known = mains.filter((hero) =>
    DEFAULT_FOUNDRY_SKINS.some((skin) => skin.hero === hero),
  );
  const fill = DEFAULT_FOUNDRY_SKINS.map((skin) => skin.hero).filter(
    (hero) => !known.includes(hero),
  );
  return [...known, ...fill].slice(0, PORTRAITS);
};

/** The built-in server's one squad before any friend has joined it. */
export const SquadsEmpty = () => {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const mains = usePersistedStore((state) => state.mainHeroes);
  const [friendsOpen, setFriendsOpen] = useState(false);

  return (
    <section className={`${SQUADS_CARD_CLASS} items-center`}>
      <div aria-hidden className='flex -space-x-2.5'>
        {portraitHeroes(mains).map((hero) => (
          <img
            alt=''
            className='h-[60px] w-11 rounded-lg border-2 border-card object-cover opacity-80'
            key={hero}
            src={heroCardImage(hero)}
          />
        ))}
      </div>
      <p className='font-bold text-[15px] leading-[1.2]'>
        {t("squads.redesign.f.empty.title")}
      </p>
      <p className='w-full max-w-[300px] text-muted-foreground text-xs leading-[1.45]'>
        {t("squads.redesign.f.empty.body")}
      </p>
      <SquadsStateButton
        icon={<UserPlusIcon />}
        onClick={() => setFriendsOpen(true)}>
        {t("squads.redesign.f.empty.addFriends")}
      </SquadsStateButton>
      <FriendsSheet
        onOpenChange={setFriendsOpen}
        onSignOut={() => {
          setFriendsOpen(false);
          void logout();
        }}
        open={friendsOpen}
        userName={user?.name ?? user?.email ?? ""}
      />
    </section>
  );
};
