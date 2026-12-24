import { Button } from "@deadlock-mods/ui/components/button";
import { DialogFooter } from "@deadlock-mods/ui/components/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@deadlock-mods/ui/components/form";
import { Input } from "@deadlock-mods/ui/components/input";
import { zodResolver } from "@hookform/resolvers/zod";
import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

const formSchema = z.object({
  profileId: z.string().trim().min(1),
});

export type ProfileImportFormData = z.infer<typeof formSchema>;

interface ProfileImportFormProps {
  onSubmit: (values: ProfileImportFormData) => void;
  onCancel: () => void;
  isLoading: boolean;
  /** No profile could be fetched for the last ID. */
  failed: boolean;
}

export const ProfileImportForm = ({
  onSubmit,
  onCancel,
  isLoading,
  failed,
}: ProfileImportFormProps) => {
  const { t } = useTranslation();
  // The form applies `errors` again whenever the object changes.
  const errors = useMemo(
    () =>
      failed
        ? { profileId: { type: "fetch", message: t("profiles.importError") } }
        : undefined,
    [failed, t],
  );
  const form = useForm<ProfileImportFormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      profileId: "",
    },
    errors,
  });

  const profileId = form.watch("profileId");

  return (
    <>
      <Form {...form}>
        <form
          id='profile-import-form'
          onSubmit={form.handleSubmit(onSubmit)}
          className='space-y-4'>
          <FormField
            control={form.control}
            name='profileId'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("profiles.profileId")}</FormLabel>
                <FormControl>
                  <Input
                    placeholder={t("profiles.profileIdPlaceholder")}
                    maxLength={50}
                    disabled={isLoading}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t("profiles.importDescription")}
                </FormDescription>
                <FormMessage role='alert' />
              </FormItem>
            )}
          />
        </form>
      </Form>

      <DialogFooter>
        <Button variant='outline' onClick={onCancel} disabled={isLoading}>
          {t("common.cancel")}
        </Button>
        <Button
          type='submit'
          form='profile-import-form'
          disabled={!profileId?.trim() || isLoading}
          icon={<DownloadSimpleIcon className='h-4 w-4' />}
          isLoading={isLoading}>
          {isLoading ? t("profiles.importing") : t("profiles.import")}
        </Button>
      </DialogFooter>
    </>
  );
};
