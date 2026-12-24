import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { RotateCcw } from "@deadlock-mods/ui/icons";
import { platform } from "@tauri-apps/plugin-os";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { KeybindRow } from "@/components/settings/keybinds/keybind-row";
import { KeyCombo } from "@/components/shared/key-combo";
import { useResolvedKeybinds } from "@/hooks/use-keybinds";
import {
  assignKeybind,
  defaultComboFor,
  KEYBIND_ACTIONS,
  KEYBIND_CATEGORIES,
  KEYBIND_DEFINITIONS,
  type KeybindAction,
  type KeyCombo as Combo,
} from "@/lib/keybinds";
import { useKeybindsDialog } from "@/lib/keybinds-dialog";
import { usePersistedStore } from "@/lib/store";

type Reassignment = { from: KeybindAction; to: KeybindAction };

export const KeybindsDialog = () => {
  const { t } = useTranslation();
  const open = useKeybindsDialog((s) => s.open);
  const opener = useKeybindsDialog((s) => s.opener);
  const hide = useKeybindsDialog((s) => s.hide);
  const keybinds = useResolvedKeybinds();
  const overrides = usePersistedStore((s) => s.keybindOverrides);
  const setKeybindOverrides = usePersistedStore((s) => s.setKeybindOverrides);
  const [recording, setRecording] = useState<KeybindAction | null>(null);
  const [reassignment, setReassignment] = useState<Reassignment | null>(null);
  const hasOverrides = Object.keys(overrides).length > 0;

  const assign = (action: KeybindAction, combo: Combo | null) => {
    const result = assignKeybind(overrides, action, combo, platform());
    setKeybindOverrides(result.overrides);
    setReassignment(
      result.displaced ? { from: result.displaced, to: action } : null,
    );
  };

  const handleOpenChange = (next: boolean) => {
    setRecording(null);
    setReassignment(null);
    if (!next) hide();
  };

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent
        className='flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-4xl'
        onCloseAutoFocus={(event) => {
          // Without a DialogTrigger, Radix would leave focus on the body.
          if (!opener) return;
          event.preventDefault();
          opener.focus();
        }}
        onEscapeKeyDown={(event) => {
          // Esc cancels the recording instead of closing the dialog.
          if (recording) event.preventDefault();
        }}>
        <DialogHeader className='border-b px-6 pt-6 pb-4'>
          <DialogTitle>{t("keybinds.title")}</DialogTitle>
          <DialogDescription>{t("keybinds.description")}</DialogDescription>
        </DialogHeader>

        <div className='min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5'>
          {KEYBIND_CATEGORIES.map((category) => (
            <section className='space-y-2' key={category}>
              <h4 className='font-semibold text-[11px] text-muted-foreground/70 uppercase tracking-wider'>
                {t(`keybinds.categories.${category}`)}
              </h4>
              <div className='grid grid-cols-1 gap-2 md:grid-cols-2'>
                {KEYBIND_ACTIONS.filter(
                  (action) => KEYBIND_DEFINITIONS[action].category === category,
                ).map((action) => (
                  <KeybindRow
                    action={action}
                    combo={keybinds.get(action) ?? null}
                    isCustomized={overrides[action] !== undefined}
                    key={action}
                    note={
                      reassignment?.to === action
                        ? t("keybinds.reassigned", {
                            action: t(`keybinds.actions.${reassignment.from}`),
                          })
                        : undefined
                    }
                    onChange={(combo) => assign(action, combo)}
                    onRecordingChange={(active) => {
                      setRecording(active ? action : null);
                      if (active) setReassignment(null);
                    }}
                    onReset={() =>
                      assign(action, defaultComboFor(action, platform()))
                    }
                    recording={recording === action}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        <DialogFooter className='items-center border-t px-6 py-4 sm:justify-between'>
          <p className='flex items-center gap-1.5 text-muted-foreground text-xs'>
            <KeyCombo combo='Alt' />
            {t("keybinds.menuBarHint")}
          </p>
          <div className='flex gap-2'>
            <Button
              disabled={!hasOverrides}
              onClick={() => {
                setKeybindOverrides({});
                setReassignment(null);
              }}
              size='sm'
              variant='outline'>
              <RotateCcw className='size-3.5' />
              {t("keybinds.resetAll")}
            </Button>
            <Button onClick={() => handleOpenChange(false)} size='sm'>
              {t("keybinds.done")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
