import type { LinkableProvider } from "@deadlock-mods/shared/auth";
import { Button, type ButtonProps } from "@deadlock-mods/ui/components/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  useAccountLinkPending,
  useStartAccountLink,
} from "@/hooks/use-linked-accounts";
import { endAccountLinkPending } from "@/lib/auth/account-link-pending";

type AccountLinkActionProps = {
  provider: LinkableProvider;
  label: string;
  accessibleLabel?: string;
  className?: string;
  icon?: ReactNode;
  variant?: ButtonProps["variant"];
};

export const AccountLinkAction = ({
  provider,
  label,
  accessibleLabel,
  className,
  icon,
  variant = "secondary",
}: AccountLinkActionProps) => {
  const { t } = useTranslation();
  const pending = useAccountLinkPending(provider);
  const { start, ready } = useStartAccountLink();

  if (pending) {
    return (
      <div className='flex min-w-0 items-center gap-2'>
        <span className='truncate text-muted-foreground text-xs' role='status'>
          {t("accountLink.waiting")}
        </span>
        <Button
          onClick={() => endAccountLinkPending(provider)}
          size='sm'
          variant='ghost'>
          {t("common.cancel")}
        </Button>
      </div>
    );
  }

  return (
    <Button
      aria-label={accessibleLabel}
      className={className}
      disabled={!ready || start.isPending}
      icon={icon}
      onClick={() => start.mutate(provider)}
      size='sm'
      variant={variant}>
      {label}
    </Button>
  );
};
