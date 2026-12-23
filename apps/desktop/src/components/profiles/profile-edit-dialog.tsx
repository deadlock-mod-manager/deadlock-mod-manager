import { FloppyDiskIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import type { ProfileId } from "@/types/profiles";
import { ProfileFormDialog } from "./profile-form-dialog";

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
  const updateProfile = usePersistedStore((state) => state.updateProfile);
  const profile = usePersistedStore((state) => state.profiles[profileId]);

  if (!profile) {
    return null;
  }

  return (
    <ProfileFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("profiles.editProfile")}
      descriptionText={t("profiles.editDescription", {
        profileName: profile.name,
      })}
      submitLabel={t("profiles.update")}
      submittingLabel={t("profiles.updating")}
      submitIcon={<FloppyDiskIcon className='h-4 w-4' />}
      idPrefix='edit-profile'
      initialName={profile.name}
      initialDescription={profile.description || ""}
      excludeProfileId={profileId}
      lockedNameNote={
        profile.isDefault
          ? t("profiles.defaultProfileEditLimitation")
          : undefined
      }
      onSubmit={async (name, description) =>
        updateProfile(profileId, { name, description })
      }
      successMessage={(profileName) =>
        t("profiles.updateSuccess", { profileName })
      }
      errorMessage={t("profiles.updateError")}
    />
  );
};
