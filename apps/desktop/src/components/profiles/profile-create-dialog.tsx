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
import { PlusIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useAnalyticsContext } from "@/contexts/analytics-context";
import logger from "@/lib/logger";
import { isProfileNameTaken } from "@/lib/profiles/profile-name";
import { usePersistedStore } from "@/lib/store";

interface ProfileCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ProfileCreateDialog = ({
  open,
  onOpenChange,
}: ProfileCreateDialogProps) => {
  const { t } = useTranslation();
  const { analytics } = useAnalyticsContext();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const createProfile = usePersistedStore((state) => state.createProfile);
  const nameExists = usePersistedStore((state) =>
    isProfileNameTaken(state.profiles, name),
  );

  const create = useMutation({
    mutationFn: async () => {
      const profileId = await createProfile(
        name.trim(),
        description.trim() || undefined,
      );
      if (!profileId) throw new RuntimeError("The profile was not created");
      return profileId;
    },
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (profileId) => {
      analytics.trackProfileCreated(profileId, 0);
      setName("");
      setDescription("");
      onOpenChange(false);
    },
    onError: (error) => {
      logger.withError(error).error("Failed to create profile");
    },
  });
  const isCreating = create.isPending;
  // The new profile is in the list before the dialog closes.
  const nameTaken = nameExists && !isCreating;
  const canCreate = !!name.trim() && !nameTaken && !isCreating;

  const changeOpen = (next: boolean) => {
    if (isCreating) return;
    create.reset();
    onOpenChange(next);
  };

  const handleCancel = () => {
    setName("");
    setDescription("");
    changeOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className='sm:max-w-[425px]'>
        <DialogHeader>
          <DialogTitle>{t("profiles.createNew")}</DialogTitle>
          <DialogDescription>
            {t("profiles.createDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          <div className='flex flex-col gap-4'>
            <Label htmlFor='profile-name'>{t("profiles.name")}</Label>
            <Input
              id='profile-name'
              aria-describedby={nameTaken ? "profile-name-error" : undefined}
              aria-invalid={nameTaken}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className='col-span-3'
              placeholder={t("profiles.namePlaceholder")}
              maxLength={50}
              disabled={isCreating}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canCreate) create.mutate();
              }}
            />
            {nameTaken && (
              <InlineMessage
                id='profile-name-error'
                title={t("profiles.nameAlreadyExists")}
              />
            )}
          </div>

          <div className='flex flex-col gap-4'>
            <Label htmlFor='profile-description'>
              {t("profiles.description")}
            </Label>
            <Textarea
              id='profile-description'
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className='col-span-3'
              placeholder={t("profiles.descriptionPlaceholder")}
              maxLength={200}
              rows={3}
              disabled={isCreating}
            />
          </div>
        </div>

        {create.isError && <InlineMessage title={t("profiles.createError")} />}

        <DialogFooter>
          <Button
            variant='outline'
            onClick={handleCancel}
            disabled={isCreating}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => create.mutate()}
            disabled={!canCreate}
            icon={<PlusIcon className='h-4 w-4' />}
            isLoading={isCreating}>
            {isCreating ? t("profiles.creating") : t("profiles.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
