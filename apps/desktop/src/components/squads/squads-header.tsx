import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { SyncServerStatus } from "@/lib/sync/server-status";

export type SquadsConnection = SyncServerStatus | "signedOut";

const DOT_CLASS = {
  checking: "bg-muted-foreground/40",
  connected: "bg-green-500",
  signedOut: "bg-yellow-400",
  unreachable: "bg-destructive",
  notASyncServer: "bg-destructive",
  incompatibleProtocol: "bg-destructive",
} satisfies Record<SquadsConnection, string>;

type SquadsHeaderProps = {
  host: string;
  connection: SquadsConnection;
  displayName?: string | null;
  children?: ReactNode;
};

export const SquadsHeader = ({
  host,
  connection,
  displayName,
  children,
}: SquadsHeaderProps) => {
  const { t } = useTranslation();

  return (
    <div className='flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-border/50 bg-card/50 px-4 py-3'>
      <div className='flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 text-sm'>
        <p className='flex min-w-0 items-center gap-2' role='status'>
          <span
            aria-hidden='true'
            className={cn(
              "size-2 shrink-0 rounded-full",
              DOT_CLASS[connection],
            )}
          />
          <span className='shrink-0 font-semibold'>
            {t(`squads.server.${connection}`)}
          </span>
          <span
            className='truncate font-mono text-muted-foreground'
            title={host}>
            {host}
          </span>
        </p>
        {displayName && (
          <p className='min-w-0 truncate text-muted-foreground'>
            {t("squads.header.signedInAs", { name: displayName })}
          </p>
        )}
      </div>
      <div className='ml-auto flex flex-wrap gap-2 empty:hidden'>
        {children}
      </div>
    </div>
  );
};
