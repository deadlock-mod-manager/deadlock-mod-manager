import { Button } from "@deadlock-mods/ui/components/button";
import { Check, Copy } from "@deadlock-mods/ui/icons";
import type { Icon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";

type CopyIdentifierRowProps = {
  icon: Icon;
  label: string;
  value: string;
};

export const CopyIdentifierRow = ({
  icon: ProviderIcon,
  label,
  value,
}: CopyIdentifierRowProps) => {
  const { t } = useTranslation();
  const { copy, copied, failed, isPending } = useCopyToClipboard();
  const copyLabel = copied
    ? t("common.copied")
    : t("friends.howToAdd.copy", { label });

  return (
    <li className='flex min-h-10 items-center gap-3 py-1.5'>
      <ProviderIcon aria-hidden className='size-5 shrink-0' />
      <div className='min-w-0 flex-1'>
        <p className='truncate font-medium text-sm'>{label}</p>
        <p className='truncate text-muted-foreground text-xs'>{value}</p>
        {failed && (
          <InlineMessage
            className='text-xs'
            title={t("friends.howToAdd.copyFailed")}
          />
        )}
      </div>
      <Button
        aria-label={copyLabel}
        className='text-muted-foreground hover:text-foreground'
        disabled={isPending}
        onClick={() => copy(value)}
        size='icon'
        title={copyLabel}
        variant='transparent'>
        {copied ? <Check className='size-4' /> : <Copy className='size-4' />}
      </Button>
    </li>
  );
};
