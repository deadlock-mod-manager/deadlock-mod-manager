import { Button } from "@deadlock-mods/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm, usePrompt } from "@/components/providers/alert-dialog";
import type { UserListItem } from "@/lib/performance/config-list";
import { usePersistedStore } from "@/lib/store";
import { ApplyConfigButton } from "./apply-config-button";
import { ConfigRow } from "./config-row";
import { useOriginLabel } from "./use-origin-label";

const IconAction = ({
  label,
  rowName,
  onClick,
  children,
}: {
  label: string;
  rowName: string;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        aria-label={`${label} ${rowName}`}
        className='h-8 w-8 text-muted-foreground'
        onClick={onClick}
        size='icon'
        variant='ghost'>
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

export const UserConfigRow = ({
  item,
  active,
}: {
  item: UserListItem;
  active: boolean;
}) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const originLabel = useOriginLabel();
  const renameUserPerfConfig = usePersistedStore(
    (state) => state.renameUserPerfConfig,
  );
  const removeUserPerfConfig = usePersistedStore(
    (state) => state.removeUserPerfConfig,
  );
  const { config } = item;

  const handleRename = async () => {
    const name = await prompt({
      title: t("performance.configs.rename.title"),
      actionButton: t("performance.configs.rename.action"),
      actionButtonVariant: "default",
      defaultValue: config.name,
      inputProps: {
        "aria-label": t("performance.configs.rename.label"),
        maxLength: 80,
      },
    });
    const trimmed = name?.trim();
    if (trimmed && trimmed !== config.name) {
      renameUserPerfConfig(config.id, trimmed);
    }
  };

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: t("performance.configs.delete.title", { name: config.name }),
      body: active
        ? t("performance.configs.delete.bodyActive")
        : t("performance.configs.delete.body"),
      actionButton: t("performance.configs.delete.action"),
      tone: "destructive",
      icon: TrashIcon,
    });
    if (confirmed) removeUserPerfConfig(config.id);
  };

  return (
    <ConfigRow
      actions={
        <>
          <IconAction
            label={t("performance.configs.rename.label")}
            rowName={config.name}
            onClick={handleRename}>
            <PencilSimpleIcon aria-hidden />
          </IconAction>
          <IconAction
            label={t("performance.configs.delete.label")}
            rowName={config.name}
            onClick={handleDelete}>
            <TrashIcon aria-hidden />
          </IconAction>
          <ApplyConfigButton
            config={{ kind: "user", config }}
            entryPoint='card'
            rowName={config.name}
          />
        </>
      }
      active={active}
      configId={item.configId}
      description={originLabel(config)}
      name={config.name}
      tier={item.tier}
      updated={formatDistanceToNow(new Date(config.createdAt), {
        addSuffix: true,
      })}
    />
  );
};
