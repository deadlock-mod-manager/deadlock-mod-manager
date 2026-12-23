import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Textarea } from "@deadlock-mods/ui/components/textarea";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";

export interface ProfileFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  descriptionText: string;
  submitLabel: string;
  submittingLabel: string;
  submitIcon: ReactNode;
  idPrefix: string;
  initialName?: string;
  initialDescription?: string;
  excludeProfileId?: ProfileId;
  /** Locks the name field and says why. */
  lockedNameNote?: string;
  resetOnSuccess?: boolean;
  onSubmit: (name: string, description: string | undefined) => Promise<boolean>;
  successMessage: (name: string) => string;
  errorMessage: string;
}

export const ProfileFormDialog = ({
  open,
  onOpenChange,
  title,
  descriptionText,
  submitLabel,
  submittingLabel,
  submitIcon,
  idPrefix,
  initialName = "",
  initialDescription = "",
  excludeProfileId,
  lockedNameNote,
  resetOnSuccess = false,
  onSubmit,
  successMessage,
  errorMessage,
}: ProfileFormDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getAllProfiles = usePersistedStore((state) => state.getAllProfiles);

  useEffect(() => {
    setName(initialName);
    setDescription(initialDescription);
  }, [initialName, initialDescription]);

  const handleSubmit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error(t("profiles.nameRequired"));
      return;
    }

    const existingProfiles = getAllProfiles();
    if (
      existingProfiles.some(
        (p) =>
          p.id !== excludeProfileId &&
          p.name.toLowerCase() === trimmedName.toLowerCase(),
      )
    ) {
      toast.error(t("profiles.nameAlreadyExists"));
      return;
    }

    setIsSubmitting(true);
    try {
      const ok = await onSubmit(trimmedName, description.trim() || undefined);
      if (ok) {
        toast.success(successMessage(trimmedName));
        if (resetOnSuccess) {
          setName("");
          setDescription("");
        }
        onOpenChange(false);
      } else {
        toast.error(errorMessage);
      }
    } catch {
      toast.error(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancel = () => {
    setName(initialName);
    setDescription(initialDescription);
    onOpenChange(false);
  };

  const nameId = `${idPrefix}-name`;
  const descId = `${idPrefix}-description`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-[425px]'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{descriptionText}</DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          <div className='flex flex-col gap-4'>
            <Label htmlFor={nameId}>{t("profiles.name")}</Label>
            <Input
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className='col-span-3'
              placeholder={t("profiles.namePlaceholder")}
              maxLength={50}
              disabled={isSubmitting || lockedNameNote !== undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter" && name.trim()) {
                  handleSubmit();
                }
              }}
            />
          </div>

          <div className='flex flex-col gap-4'>
            <Label htmlFor={descId}>{t("profiles.description")}</Label>
            <Textarea
              id={descId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className='col-span-3'
              placeholder={t("profiles.descriptionPlaceholder")}
              maxLength={200}
              rows={3}
              disabled={isSubmitting}
            />
          </div>

          {lockedNameNote && (
            <p className='text-sm text-muted-foreground text-center'>
              {lockedNameNote}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant='outline'
            onClick={handleCancel}
            disabled={isSubmitting}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!name.trim() || isSubmitting}
            icon={submitIcon}
            isLoading={isSubmitting}>
            {isSubmitting ? submittingLabel : submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
