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
import { FloppyDiskIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { isProfileNameTaken } from "@/lib/profiles/profile-name";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";

interface ProfileEditDialogProps {
  profileId: ProfileId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ProfileEditDialog = ({
  profileId,
  open,
  onOpenChange,
}: ProfileEditDialogProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const updateProfile = usePersistedStore((state) => state.updateProfile);
  const profile = usePersistedStore((state) => state.profiles[profileId]);
  const nameTaken = usePersistedStore((state) =>
    isProfileNameTaken(state.profiles, name, profileId),
  );

  useEffect(() => {
    if (profile) {
      setName(profile.name);
      setDescription(profile.description || "");
    }
  }, [profile]);

  const handleUpdate = () => {
    updateProfile(profileId, {
      name: name.trim(),
      description: description.trim() || undefined,
    });
    onOpenChange(false);
  };

  const handleCancel = () => {
    if (profile) {
      setName(profile.name);
      setDescription(profile.description || "");
    }
    onOpenChange(false);
  };

  if (!profile) {
    return null;
  }

  const canUpdate = !!name.trim() && !nameTaken && !profile.isDefault;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-[425px]'>
        <DialogHeader>
          <DialogTitle>{t("profiles.editProfile")}</DialogTitle>
          <DialogDescription>
            {t("profiles.editDescription", { profileName: profile.name })}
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
              disabled={profile.isDefault}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canUpdate) handleUpdate();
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
            />
          </div>

          {profile.isDefault && (
            <p className='text-sm text-muted-foreground col-span-4 text-center'>
              {t("profiles.defaultProfileEditLimitation")}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant='outline' onClick={handleCancel}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={handleUpdate}
            disabled={!canUpdate}
            icon={<FloppyDiskIcon className='h-4 w-4' />}>
            {t("profiles.update")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
