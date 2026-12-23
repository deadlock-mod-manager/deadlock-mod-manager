import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { ImageIcon, LinkIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { presenceLinks } from "@/lib/game-presence/setup";
import { usePersistedStore } from "@/lib/store";
import type { PresencePresetFile } from "@/lib/validation/presence-preset";

interface ImportPresetDialogProps {
  preset: PresencePresetFile;
  onClose: () => void;
}

export const ImportPresetDialog = ({
  preset,
  onClose,
}: ImportPresetDialogProps) => {
  const { t } = useTranslation();
  const addPreset = usePersistedStore((s) => s.addGamePresencePreset);
  const { images, buttons } = presenceLinks(preset.setup);
  const links = [
    ...images.map((url) => ({ url, icon: ImageIcon, kind: "image" })),
    ...buttons.map((url) => ({ url, icon: LinkIcon, kind: "button" })),
  ];

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("gamePresence.presets.importTitle", { name: preset.name })}
          </DialogTitle>
          <DialogDescription>
            {t("gamePresence.presets.importBody")}
          </DialogDescription>
        </DialogHeader>
        {links.length > 0 && (
          <div className='space-y-2'>
            <p className='font-semibold text-xs'>
              {t("gamePresence.presets.importLinks")}
            </p>
            <ul className='max-h-48 space-y-2 overflow-y-auto rounded-md bg-muted/40 p-3'>
              {links.map(({ url, icon: LinkKindIcon, kind }) => (
                <li className='flex gap-2 text-xs' key={`${kind}-${url}`}>
                  <LinkKindIcon
                    aria-hidden
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                  <span className='break-all font-mono'>{url}</span>
                </li>
              ))}
            </ul>
            <p className='text-muted-foreground text-xs'>
              {t("gamePresence.presets.importLinksNote")}
            </p>
          </div>
        )}
        <DialogFooter>
          <Button onClick={onClose} variant='outline'>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => {
              addPreset(preset.name, preset.setup);
              toast.success(
                t("gamePresence.presets.imported", { name: preset.name }),
              );
              onClose();
            }}>
            {t("gamePresence.presets.import")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
