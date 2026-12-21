import { PlusIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useAnalyticsContext } from "@/contexts/analytics-context";
import { usePersistedStore } from "@/lib/store";
import { ProfileFormDialog } from "./profile-form-dialog";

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
  const createProfile = usePersistedStore((state) => state.createProfile);

  return (
    <ProfileFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("profiles.createNew")}
      descriptionText={t("profiles.createDescription")}
      submitLabel={t("profiles.create")}
      submittingLabel={t("profiles.creating")}
      submitIcon={<PlusIcon className='h-4 w-4' />}
      idPrefix='profile'
      resetOnSuccess
      onSubmit={async (name, description) => {
        const profileId = await createProfile(name, description);
        if (profileId) {
          analytics.trackProfileCreated(profileId, 0);
          return true;
        }
        return false;
      }}
      successMessage={(profileName) =>
        t("profiles.createSuccess", { profileName })
      }
      errorMessage={t("profiles.createError")}
    />
  );
};
