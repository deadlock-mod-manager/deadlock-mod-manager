import { Button } from "@deadlock-mods/ui/components/button";
import { SparkleIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import {
  addSuggestedHeroes,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import { useSuggestedMainHeroes } from "@/lib/squads/use-suggested-main-heroes";

type MainHeroesSuggestButtonProps = {
  value: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** Whose match history the suggestion reads; null falls back to the local Steam account. */
  steamId: string | null;
};

export const MainHeroesSuggestButton = ({
  value,
  onChange,
  steamId,
}: MainHeroesSuggestButtonProps) => {
  const { t } = useTranslation();
  const suggestion = useSuggestedMainHeroes(steamId);
  const suggest = useMutation({
    mutationFn: suggestion.suggest,
    onSuccess: (heroes) => {
      if (heroes.length === 0) return;
      onChange(addSuggestedHeroes(value, heroes));
    },
  });

  return (
    <div className='flex shrink-0 items-center gap-3'>
      {suggest.data?.length === 0 && (
        <InlineMessage
          className='text-xs'
          title={t("squads.advanced.mainHeroesNoHistory")}
          tone='note'
        />
      )}
      <Button
        className='h-[33px] px-[13px] text-[13px] leading-[17px]'
        disabled={suggest.isPending}
        icon={<SparkleIcon />}
        onClick={() => suggest.mutate()}
        variant='outline'>
        {suggest.isPending
          ? t("squads.advanced.mainHeroesSuggesting")
          : t("squads.advanced.mainHeroesSuggest")}
      </Button>
    </div>
  );
};
