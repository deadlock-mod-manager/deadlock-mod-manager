import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { cn } from "@deadlock-mods/ui/lib/utils";
import { CheckCircleIcon, PlusIcon } from "@phosphor-icons/react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { SourceCard } from "./source-card";
import { VerifiedBadge } from "./verified-badge";

interface SourceDirectoryCardProps {
  entry: SourceDirectoryEntryDto;
  added: boolean;
  onAdd: () => void;
}

export const SourceDirectoryCard = ({
  entry,
  added,
  onAdd,
}: SourceDirectoryCardProps) => {
  const { t } = useTranslation();
  const addedOnMount = useRef(added);
  return (
    <SourceCard
      action={
        added ? (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1.5 font-medium text-emerald-400 text-sm",
              !addedOnMount.current &&
                "motion-safe:fade-in motion-safe:zoom-in-75 motion-safe:animate-in motion-safe:duration-300 motion-safe:ease-[var(--ease-dmm-smooth)]",
            )}>
            <CheckCircleIcon aria-hidden className='size-4' weight='fill' />
            {t("sourceDirectory.added")}
          </span>
        ) : (
          <Button
            aria-label={t("sourceDirectory.addNamed", { name: entry.name })}
            className='shrink-0'
            onClick={onAdd}
            size='sm'>
            <PlusIcon aria-hidden />
            {t("sourceDirectory.add")}
          </Button>
        )
      }
      badge={entry.reviewState === "approved" && <VerifiedBadge />}
      entry={entry}
      label={t("sourceDirectory.openSource", { name: entry.name })}
      to={`/sources/${encodeURIComponent(entry.id)}`}
    />
  );
};
