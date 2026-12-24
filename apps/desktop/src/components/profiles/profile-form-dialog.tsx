import { RuntimeError } from "@deadlock-mods/common/client-errors";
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
import { Textarea } from "@deadlock-mods/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import logger from "@/lib/logger";
import { isProfileNameTaken } from "@/lib/profiles/profile-name";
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
  errorMessage,
}: ProfileFormDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);

  const nameExists = usePersistedStore((state) =>
    isProfileNameTaken(state.profiles, name, excludeProfileId),
  );

  useEffect(() => {
    setName(initialName);
    setDescription(initialDescription);
  }, [initialName, initialDescription]);

  const submit = useMutation({
    mutationFn: async () => {
      const ok = await onSubmit(name.trim(), description.trim() || undefined);
      if (!ok) throw new RuntimeError(errorMessage);
    },
    meta: { skipGlobalErrorHandler: true },
    onSuccess: () => {
      if (resetOnSuccess) {
        setName("");
        setDescription("");
      }
      onOpenChange(false);
    },
    onError: (error) => {
      logger.withError(error).error("Failed to save profile");
    },
  });

  const isSubmitting = submit.isPending;
  // The new profile is in the list before the dialog closes.
  const nameTaken = nameExists && !isSubmitting;
  const canSubmit = !!name.trim() && !nameTaken && !isSubmitting;

  const changeOpen = (next: boolean) => {
    if (isSubmitting) return;
    submit.reset();
    onOpenChange(next);
  };

  const handleCancel = () => {
    setName(initialName);
    setDescription(initialDescription);
    changeOpen(false);
  };

  const nameId = `${idPrefix}-name`;
  const nameErrorId = `${idPrefix}-name-error`;
  const descId = `${idPrefix}-description`;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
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
              aria-describedby={nameTaken ? nameErrorId : undefined}
              aria-invalid={nameTaken}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className='col-span-3'
              placeholder={t("profiles.namePlaceholder")}
              maxLength={50}
              disabled={isSubmitting || lockedNameNote !== undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSubmit) {
                  submit.mutate();
                }
              }}
            />
            {nameTaken && (
              <InlineMessage
                id={nameErrorId}
                title={t("profiles.nameAlreadyExists")}
              />
            )}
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

        {submit.isError && <InlineMessage title={errorMessage} />}

        <DialogFooter>
          <Button
            variant='outline'
            onClick={handleCancel}
            disabled={isSubmitting}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => submit.mutate()}
            disabled={!canSubmit}
            icon={submitIcon}
            isLoading={isSubmitting}>
            {isSubmitting ? submittingLabel : submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
