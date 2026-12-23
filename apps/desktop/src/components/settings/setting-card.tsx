import { CustomSettingType } from "@deadlock-mods/shared";
import {
  Check,
  PencilIcon,
  SaveIcon,
  TrashIcon,
} from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { OutdatedConvarBadge } from "@/components/settings/outdated-convar-badge";
import { SwitchStatus } from "@/components/settings/setting-row";
import { InlineMessage } from "@/components/shared/inline-message";
import { useRemovedConvars } from "@/hooks/performance/use-perf-queries";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { usePersistedStore } from "@/lib/store";
import type { LocalSetting } from "@/types/settings";

const WHITESPACE_REGEX = /\s+/;
const LAUNCH_OPTION_PREFIX_REGEX = /^[+-]/;

import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { Switch } from "@deadlock-mods/ui/components/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";

type CommandError =
  | "settings.commandKeyRequired"
  | "settings.commandValueRequired";

type SettingsCardProps = {
  setting: LocalSetting | undefined;
  onChange: (newValue: boolean) => void;
  disabled?: boolean;
  subtitle?: string;
};

const parseCommand = (input: string) => {
  const t = input.trim();
  const [k, ...rest] = t.split(WHITESPACE_REGEX);
  const key = (k || "").trim();
  const value = (rest.join(" ") || "").trim();
  return { key, value };
};

const Command = ({ setting }: Pick<SettingsCardProps, "setting">) => {
  const { t } = useTranslation();
  const { copy, copied, failed } = useCopyToClipboard();
  if (!setting) {
    return null;
  }

  if (setting.type !== CustomSettingType.LAUNCH_OPTION) {
    if (!setting.key && !setting.value) return null;
    return (
      <code>
        {setting.key} {setting.value}
      </code>
    );
  }

  const command = `${setting.key} ${setting.value}`.trim();

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className='flex cursor-copy flex-row items-center gap-2 bg-transparent p-0 text-left'
            onClick={() => copy(command)}
            type='button'>
            {t("settings.commandLabel")}:{" "}
            <span className='font-mono text-sm underline decoration-dotted underline-offset-4'>
              {command}
            </span>
            {copied && (
              <span className='flex items-center gap-1 text-xs'>
                <Check aria-hidden className='size-3.5' />
                {t("common.copied")}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent>
          <p>{t("settings.copyToClipboardTooltip")}</p>
        </TooltipContent>
      </Tooltip>
      {failed && <InlineMessage title={t("common.copyFailed")} />}
    </>
  );
};

export const SettingCardSkeleton = () => {
  return (
    <div className='flex flex-row items-center justify-between rounded-md border border-border/30 bg-background/40 px-4 py-3'>
      <div className='flex flex-col gap-2'>
        <h3 className='font-medium text-lg'>
          <Skeleton className='h-6 w-48' />
        </h3>
        <div className='text-muted-foreground text-sm'>
          <Skeleton className='h-4 w-96' />
        </div>
      </div>
      <div aria-hidden='true' className='flex items-center space-x-2'>
        <Switch disabled />
        <Skeleton className='h-4 w-16' />
      </div>
    </div>
  );
};

const SettingCard = ({
  setting,
  onChange,
  disabled = false,
  subtitle,
}: SettingsCardProps) => {
  const { t } = useTranslation();
  const convarName = setting?.key.replace(LAUNCH_OPTION_PREFIX_REGEX, "") ?? "";
  const isOutdated = useRemovedConvars([convarName])?.has(convarName);
  const addSetting = usePersistedStore((s) => s.addSetting);
  const removeSetting = usePersistedStore((s) => s.removeSetting);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editCmd, setEditCmd] = useState("");
  const [cmdError, setCmdError] = useState<CommandError | null>(null);

  if (!setting) {
    return <SettingCardSkeleton />;
  }
  const custom = setting.id.startsWith("local_setting_");
  const switchId = `toggle-setting-${setting.id}`;
  const subtitleId = subtitle ? `${switchId}-subtitle` : undefined;
  const cmdErrorId = `cmd-${setting.id}-error`;
  const commandId =
    setting.key || setting.value ? `${switchId}-command` : undefined;
  const describedBy =
    [subtitleId, commandId].filter(Boolean).join(" ") || undefined;

  const openEdit = () => {
    setEditName(setting.description ?? "");
    const valueStr = setting.value ? ` ${setting.value}` : "";
    const cmd = `${setting.key}${valueStr}`;
    setEditCmd(cmd.trim());
    setCmdError(null);
    setEditOpen(true);
  };

  const saveEdit = () => {
    if (!custom) {
      return;
    }

    const { key, value } = parseCommand(editCmd);
    if (!key) {
      return setCmdError("settings.commandKeyRequired");
    }
    if (setting.type === CustomSettingType.LAUNCH_OPTION && !value) {
      return setCmdError("settings.commandValueRequired");
    }

    const updated: LocalSetting = {
      ...setting,
      description: editName?.trim() || setting.description,
      key,
      value,
      updatedAt: new Date(),
    };

    addSetting(updated);
    setEditOpen(false);
  };

  const deleteSetting = () => {
    if (!custom) {
      return;
    }
    removeSetting(setting.id);
  };

  return (
    <>
      <div className='flex flex-row items-center justify-between gap-4 rounded-md border border-border/30 bg-background/40 px-4 py-3 transition-colors hover:bg-muted/30'>
        <div className='flex min-w-0 flex-col gap-1'>
          <h3 className='font-bold text-sm'>
            {setting.description} {custom && <Badge>Custom</Badge>}{" "}
            {isOutdated && <OutdatedConvarBadge />}
          </h3>
          {subtitle && (
            <p className='text-muted-foreground text-sm' id={subtitleId}>
              {subtitle}
            </p>
          )}
          <div className='text-muted-foreground text-sm' id={commandId}>
            <Command setting={setting} />
          </div>
        </div>

        <div className='flex shrink-0 items-center space-x-2'>
          {custom && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-label={t("common.edit")}
                    onClick={openEdit}
                    size='icon'
                    variant='ghost'>
                    <PencilIcon className='h-4 w-4' />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{t("common.edit")}</p>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    aria-label={t("common.delete")}
                    onClick={deleteSetting}
                    size='icon'
                    variant='ghost'>
                    <TrashIcon className='h-4 w-4' />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{t("common.delete")}</p>
                </TooltipContent>
              </Tooltip>
            </>
          )}

          <Switch
            aria-describedby={describedBy}
            aria-label={
              setting.description || `${setting.key} ${setting.value}`.trim()
            }
            checked={setting.enabled}
            disabled={disabled}
            id={switchId}
            onCheckedChange={onChange}
          />
          <SwitchStatus checked={setting.enabled} htmlFor={switchId} />
        </div>
      </div>

      {/* dialog for custom settings */}
      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.editCustomOptionTitle")}</DialogTitle>
          </DialogHeader>

          <div className='flex flex-col gap-4'>
            <div className='flex flex-col gap-2'>
              <Label htmlFor={`name-${setting.id}`}>{t("ui.name")}</Label>
              <Input
                id={`name-${setting.id}`}
                onChange={(e) => setEditName(e.target.value)}
                placeholder={t("settings.placeholderFov")}
                value={editName}
              />
            </div>

            <div className='flex flex-col gap-2'>
              <Label htmlFor={`cmd-${setting.id}`}>
                {t("settings.commandLabel")}
              </Label>
              <Input
                aria-describedby={cmdError ? cmdErrorId : undefined}
                aria-invalid={cmdError !== null}
                id={`cmd-${setting.id}`}
                onChange={(e) => {
                  setEditCmd(e.target.value);
                  setCmdError(null);
                }}
                placeholder={t("settings.placeholderCommand")}
                value={editCmd}
              />
              {cmdError && (
                <InlineMessage
                  className='text-xs'
                  id={cmdErrorId}
                  title={t(cmdError)}
                />
              )}
              <span className='text-muted-foreground text-xs'>
                {t("settings.formatCommandHint")}
              </span>
            </div>
          </div>

          <DialogFooter>
            <Button icon={<SaveIcon className='h-4 w-4' />} onClick={saveEdit}>
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default SettingCard;
