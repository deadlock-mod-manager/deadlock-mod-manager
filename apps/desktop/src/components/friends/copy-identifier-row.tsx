import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Check, Copy } from "@deadlock-mods/ui/icons";
import type { Icon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { createLogger } from "@/lib/logger";

const logger = createLogger("friends");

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
  const copy = useMutation({
    mutationFn: () => writeText(value),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to copy a friend identifier");
      toast.error(t("friends.howToAdd.copyFailed"));
    },
  });
  const copyLabel = t("friends.howToAdd.copy", { label });

  return (
    <li className='flex min-h-10 items-center gap-3 py-1.5'>
      <ProviderIcon aria-hidden className='size-5 shrink-0' />
      <div className='min-w-0 flex-1'>
        <p className='truncate font-medium text-sm'>{label}</p>
        <p className='truncate text-muted-foreground text-xs'>{value}</p>
      </div>
      <Button
        aria-label={copyLabel}
        className='text-muted-foreground hover:text-foreground'
        disabled={copy.isPending}
        onClick={() => copy.mutate()}
        size='icon'
        title={copyLabel}
        variant='transparent'>
        {copy.isSuccess ? (
          <Check className='size-4' />
        ) : (
          <Copy className='size-4' />
        )}
      </Button>
    </li>
  );
};
