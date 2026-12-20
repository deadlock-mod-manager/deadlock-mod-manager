import type { ModDto } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { useApp } from "@/components/providers/app";
import type { ModsCollection } from "@/lib/mods/mod-detail-navigation";

type CatalogModAuthorProps = {
  mod: ModDto;
  collection: ModsCollection;
  linked: boolean;
};

export const CatalogModAuthor = ({
  mod,
  collection,
  linked,
}: CatalogModAuthorProps) => {
  const { t } = useTranslation();
  const { navigate } = useApp();
  const authorId = mod.modAuthorId;

  if (!linked || authorId === null) {
    return (
      <span
        className='overflow-clip text-ellipsis text-nowrap text-muted-foreground text-sm'
        title={mod.author}>
        {t("mods.by")} {mod.author}
      </span>
    );
  }

  const showMore = t("mods.showMoreByAuthor", { author: mod.author });
  return (
    <button
      aria-label={showMore}
      className='overflow-clip text-ellipsis text-nowrap rounded-sm text-left text-muted-foreground text-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
      onClick={(event) => {
        event.stopPropagation();
        navigate(`/authors/${authorId}`, { state: { collection } });
      }}
      title={showMore}
      type='button'>
      {t("mods.by")} {mod.author}
    </button>
  );
};
