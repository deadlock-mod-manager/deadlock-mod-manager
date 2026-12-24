import { Button } from "@deadlock-mods/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import {
  ArrowCounterClockwiseIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { ExportPresetButton } from "@/components/settings/game-presence/export-preset-button";
import { ImportPresetButton } from "@/components/settings/game-presence/import-preset-button";
import { usePresetNames } from "@/components/settings/game-presence/use-preset-names";
import type { PresenceDraft } from "@/hooks/use-presence-draft";
import { findSetupProblem } from "@/lib/game-presence/setup";
import { usePersistedStore } from "@/lib/store";

const DEFAULT_PRESET_VALUE = "__default__";

export const PresetBar = ({ draft }: { draft: PresenceDraft }) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { saveAsNew, rename } = usePresetNames(draft);
  const presets = usePersistedStore((s) => s.gamePresencePresets);
  const deletePreset = usePersistedStore((s) => s.deleteGamePresencePreset);
  const active = presets.find((preset) => preset.id === draft.activeId);

  const switchPreset = async (value: string) => {
    if (
      draft.isEdited &&
      !(await confirm({
        title: t("gamePresence.presets.discardTitle"),
        body: t("gamePresence.presets.discardBody"),
        actionButton: t("gamePresence.presets.discardAction"),
        cancelButton: t("common.cancel"),
      }))
    ) {
      return;
    }
    draft.switchTo(value === DEFAULT_PRESET_VALUE ? null : value);
  };

  const remove = async () => {
    if (!active) return;
    const confirmed = await confirm({
      title: t("gamePresence.presets.deleteTitle", { name: active.name }),
      body: t("gamePresence.presets.deleteBody"),
      actionButton: t("common.delete"),
      cancelButton: t("common.cancel"),
      tone: "destructive",
    });
    if (!confirmed) return;
    deletePreset(active.id);
    draft.discard();
  };

  return (
    <div className='flex flex-wrap items-center gap-2 border-border/50 border-y py-3'>
      <span className='font-medium text-muted-foreground text-xs'>
        {t("gamePresence.presets.label")}
      </span>
      <Select
        onValueChange={switchPreset}
        value={active?.id ?? DEFAULT_PRESET_VALUE}>
        <SelectTrigger
          aria-label={t("gamePresence.presets.label")}
          className='h-8 w-52 bg-background/70 normal-case'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT_PRESET_VALUE}>
            {t("gamePresence.presets.default")}
          </SelectItem>
          {presets.map((preset) => (
            <SelectItem key={preset.id} value={preset.id}>
              {preset.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {active && (
        <>
          <Button
            aria-label={t("gamePresence.presets.rename")}
            className='size-8'
            onClick={() => rename(active)}
            size='icon'
            title={t("gamePresence.presets.rename")}
            variant='ghost'>
            <PencilSimpleIcon aria-hidden />
          </Button>
          <Button
            aria-label={t("gamePresence.presets.delete")}
            className='size-8'
            onClick={remove}
            size='icon'
            title={t("gamePresence.presets.delete")}
            variant='ghost'>
            <TrashIcon aria-hidden />
          </Button>
        </>
      )}
      {draft.isEdited && (
        <span className='font-semibold text-primary text-xs'>
          {t("gamePresence.presets.edited")}
        </span>
      )}
      <div className='ml-auto flex flex-wrap gap-1'>
        <Button
          disabled={findSetupProblem(draft.setup) !== null}
          icon={<PlusIcon aria-hidden />}
          onClick={saveAsNew}
          size='sm'
          variant='ghost'>
          {t("gamePresence.presets.saveAsNew")}
        </Button>
        <ImportPresetButton />
        <ExportPresetButton preset={draft.isEdited ? undefined : active} />
        <Button
          icon={<ArrowCounterClockwiseIcon aria-hidden />}
          onClick={draft.reset}
          size='sm'
          variant='ghost'>
          {t("gamePresence.resetAll")}
        </Button>
      </div>
    </div>
  );
};
