import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import {
  RadioGroup,
  RadioGroupItem,
} from "@deadlock-mods/ui/components/radio-group";
import { CheckIcon, FilesIcon, InfoIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { vpksPerArchive } from "@/lib/mods/mod-variants";
import { cn } from "@/lib/utils";
import type { ModFile, ModFileTree } from "@/types/mods";
import { ChooseSharedVariantCheckboxRow } from "./choose-shared-variant-checkbox-row";
import { VARIANT_RADIO } from "./choose-shared-variant-control-classes";
import { ChooseSharedVariantFileRow } from "./choose-shared-variant-file-row";
import { SKIN_DIALOG_BUTTON } from "./prompt-button-classes";
import { SKIN_DIALOG } from "./squad-dialog-classes";
import { SquadDialogIcon } from "./squad-dialog-icon";
import {
  SQUAD_FIELD_LABEL,
  SQUAD_FIELD_NOTICE,
} from "./squad-dialog-field-classes";

type ChooseSharedVariantDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modName: string;
  /** The friend who shares the skin; left out for your own skin. */
  memberName?: string;
  tree: ModFileTree;
  onConfirm: (chosen: ModFileTree) => void;
};

/**
 * The VPKs of the one archive holding several are read as versions of the
 * skin, and every other file as an optional extra. Any other shape is a plain
 * list of files.
 */
const versionIndexes = (files: readonly ModFile[]): number[] | null => {
  if (files.some((file) => !file.archive_name)) return null;
  const several = [...vpksPerArchive(files)].flatMap(([archive, count]) =>
    count > 1 ? [archive] : [],
  );
  if (several.length !== 1) return null;
  return files.flatMap((file, index) =>
    file.archive_name === several[0] ? [index] : [],
  );
};

export const ChooseSharedVariantDialog = ({
  open,
  onOpenChange,
  modName,
  memberName,
  tree,
  onConfirm,
}: ChooseSharedVariantDialogProps) => {
  const { t } = useTranslation();
  const idPrefix = useId();
  const versions = versionIndexes(tree.files);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => {
    const picked = tree.files.flatMap((file, index) =>
      file.is_selected ? [index] : [],
    );
    if (!versions) return new Set(picked);
    const pickedVersions = picked.filter((index) => versions.includes(index));
    return new Set([
      ...picked.filter((index) => !versions.includes(index)),
      ...(pickedVersions.length > 0 ? pickedVersions : versions).slice(0, 1),
    ]);
  });

  const toggle = (index: number, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(index);
      else next.delete(index);
      return next;
    });
  const pickVersion = (index: number) =>
    setSelected(
      (current) =>
        new Set([
          ...[...current].filter((entry) => !versions?.includes(entry)),
          index,
        ]),
    );
  const rowId = (index: number) => `${idPrefix}-${index}`;
  const entries = tree.files.map((file, index) => ({ file, index }));
  const versionEntries = entries.filter(({ index }) =>
    versions?.includes(index),
  );
  const extraEntries = entries.filter(
    ({ index }) => !versions?.includes(index),
  );
  const pickedVersion = versions?.find((index) => selected.has(index));

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className={cn(
          SKIN_DIALOG.content,
          "max-h-[80vh] max-w-[460px] grid-rows-[auto_minmax(0,1fr)_auto]",
        )}>
        <DialogHeader className={SKIN_DIALOG.header}>
          <div className={SKIN_DIALOG.titleRow}>
            <SquadDialogIcon tone='pending'>
              <FilesIcon />
            </SquadDialogIcon>
            <DialogTitle className={SKIN_DIALOG.title}>
              {t("squads.redesign.f.chooseFiles.title", { mod: modName })}
            </DialogTitle>
          </div>
          <DialogDescription className={SKIN_DIALOG.description}>
            {versions
              ? memberName
                ? t("squads.redesign.f.chooseFiles.versionsFromFriend", {
                    name: memberName,
                  })
                : t("squads.redesign.f.chooseFiles.versions")
              : t("squads.redesign.f.chooseFiles.files")}
          </DialogDescription>
        </DialogHeader>
        <div className={cn(SKIN_DIALOG.body, "min-h-0 overflow-y-auto")}>
          {versions && (
            <>
              <p className={SQUAD_FIELD_LABEL}>
                {t("squads.redesign.f.chooseFiles.versionLabel")}
              </p>
              <RadioGroup
                className='gap-3'
                onValueChange={(value) => pickVersion(Number(value))}
                value={
                  pickedVersion === undefined ? "" : String(pickedVersion)
                }>
                {versionEntries.map(({ file, index }) => (
                  <ChooseSharedVariantFileRow
                    control={
                      <RadioGroupItem
                        className={VARIANT_RADIO}
                        id={rowId(index)}
                        value={String(index)}
                      />
                    }
                    file={file}
                    highlighted={selected.has(index)}
                    htmlFor={rowId(index)}
                    key={index}
                  />
                ))}
              </RadioGroup>
              {extraEntries.length > 0 && (
                <p className={SQUAD_FIELD_LABEL}>
                  {t("squads.redesign.f.chooseFiles.extrasLabel")}
                </p>
              )}
            </>
          )}
          {extraEntries.map(({ file, index }) => (
            <ChooseSharedVariantCheckboxRow
              checked={selected.has(index)}
              file={file}
              id={rowId(index)}
              key={index}
              onCheckedChange={(on) => toggle(index, on)}
            />
          ))}
          {memberName && (
            <p className={SQUAD_FIELD_NOTICE}>
              <InfoIcon aria-hidden />
              {t("squads.redesign.f.chooseFiles.onlyYourPc")}
            </p>
          )}
        </div>
        <DialogFooter className={SKIN_DIALOG.footer}>
          <Button
            className={SKIN_DIALOG_BUTTON.ghost}
            onClick={() => onOpenChange(false)}
            variant='ghost'>
            {t("squads.redesign.f.chooseFiles.cancel")}
          </Button>
          <Button
            className={SKIN_DIALOG_BUTTON.primary}
            disabled={selected.size === 0}
            icon={<CheckIcon />}
            onClick={() =>
              onConfirm({
                ...tree,
                files: tree.files.map((file, index) => ({
                  ...file,
                  is_selected: selected.has(index),
                })),
              })
            }>
            {t("squads.redesign.f.chooseFiles.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
