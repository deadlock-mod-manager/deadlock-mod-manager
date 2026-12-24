import { Folder } from "@deadlock-mods/ui/icons";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useApp } from "@/components/providers/app";
import { getMod } from "@/lib/api-client";
import {
  findModInModsListCache,
  modDetailQueryKey,
} from "@/lib/mods/mod-query-cache";
import { parseSubmissionSlug } from "@/lib/mods/submission-ref";
import { STALE_TIME_API } from "@/lib/query-constants";
import type { LocalMod } from "@/types/mods";
import { ModSourceIcon } from "@/components/shared/mod-source-icon";

export const LibraryModAuthor = ({
  mod,
}: {
  mod: Pick<LocalMod, "remoteId" | "author" | "modAuthorId" | "source">;
}) => {
  const { t } = useTranslation();
  const { navigate } = useApp();
  const queryClient = useQueryClient();
  const openProfile = useMutation({
    mutationFn: async () => {
      if (mod.modAuthorId) return mod.modAuthorId;
      const cached = findModInModsListCache(queryClient, mod.remoteId);
      if (cached?.modAuthorId) return cached.modAuthorId;
      const details = await queryClient.fetchQuery({
        queryKey: modDetailQueryKey(mod.remoteId),
        queryFn: () => getMod(mod.remoteId),
        staleTime: STALE_TIME_API,
        retry: 1,
        networkMode: "always",
        meta: { skipGlobalErrorHandler: true },
      });
      return details.modAuthorId;
    },
    onSuccess: (authorId) => {
      if (!authorId) {
        toast.warning(t("authorPage.notFoundTitle"));
        return;
      }
      navigate(`/authors/${authorId}`, {
        state: { collection: "library" },
      });
    },
  });

  if (mod.remoteId.startsWith("local-")) {
    const author = mod.author.trim();
    // Custom mods are saved as "Unknown", or its translation from the form,
    // when no author is given.
    if (
      !author ||
      author === "Unknown" ||
      author === t("modForm.unknownAuthor")
    ) {
      return (
        <span className='inline-flex max-w-full items-center gap-1.5'>
          <Folder className='size-3.5 shrink-0' />
          <span className='truncate'>{t("mods.fromYourFiles")}</span>
        </span>
      );
    }
    // No source icon: the card's Custom badge already says where it came from.
    return (
      <span className='block truncate' title={author}>
        {t("mods.by")} {author}
      </span>
    );
  }

  if (
    !mod.modAuthorId &&
    parseSubmissionSlug(mod.remoteId)?.provider !== "gamebanana"
  ) {
    return (
      <span
        className='inline-flex max-w-full items-center gap-1.5'
        title={mod.author}>
        <span className='truncate'>
          {t("mods.by")} {mod.author}
        </span>
        <ModSourceIcon source={mod.source} />
      </span>
    );
  }

  const label = t("mods.showMoreByAuthor", { author: mod.author });
  return (
    <button
      aria-label={label}
      aria-busy={openProfile.isPending}
      disabled={openProfile.isPending}
      className='max-w-full truncate rounded-sm text-left text-muted-foreground text-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60'
      onClick={(event) => {
        event.stopPropagation();
        openProfile.mutate();
      }}
      title={label}
      type='button'>
      {t("mods.by")} {mod.author}
    </button>
  );
};
