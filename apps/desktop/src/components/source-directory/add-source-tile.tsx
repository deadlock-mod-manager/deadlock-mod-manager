import { LinkSimpleIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

export const AddSourceTile = ({
  onClick,
  title,
}: {
  onClick: () => void;
  title?: string;
}) => {
  const { t } = useTranslation();
  return (
    <button
      className='group flex h-full min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border border-dashed bg-card/70 p-6 text-center transition-colors hover:border-foreground/30 hover:bg-card focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
      onClick={onClick}
      type='button'>
      <span className='flex size-11 items-center justify-center rounded-full border border-border bg-muted/40 text-muted-foreground transition-colors group-hover:border-primary/40 group-hover:text-primary'>
        <LinkSimpleIcon aria-hidden className='size-5' />
      </span>
      <span className='space-y-1'>
        <span className='block font-semibold'>
          {title ?? t("sourceDirectory.addTileTitle")}
        </span>
        <span className='block text-muted-foreground text-sm'>
          {t("sourceDirectory.addTileHint")}
        </span>
      </span>
    </button>
  );
};
