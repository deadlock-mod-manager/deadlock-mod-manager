import type { ModDto, SharedProfile } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@deadlock-mods/ui/components/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { ImportIcon } from "@deadlock-mods/ui/icons";
import { useMutation, useQueries } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useProfileImport } from "@/hooks/use-profile-import";
import { getMod, getProfile } from "@/lib/api-client";
import { notifyDesktop } from "@/lib/desktop-notifications";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { describeImportResult } from "@/lib/profiles/import-failures";
import { reportResult } from "@/lib/report-result";
import {
  getProfileModCandidateIds,
  rewriteProfileIdentities,
} from "@/lib/profiles/import-profile-shared";
import { cn } from "@/lib/utils";
import { ImportResultView } from "./import-result-view";
import {
  ProfileImportForm,
  type ProfileImportFormData,
} from "./profile-import-form";
import { ProfilePreview } from "./profile-preview";

export const ProfileImportDialog = ({
  disabled = false,
}: {
  disabled?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const [importedProfile, setImportedProfile] = useState<SharedProfile | null>(
    null,
  );
  const [legacySelections, setLegacySelections] = useState<
    Record<number, string>
  >({});
  // Set by a try to create the profile while some items are still ambiguous.
  const [showMissing, setShowMissing] = useState(false);
  const { t } = useTranslation();
  const { createProfileFromImport, importProgress } = useProfileImport();

  const fetchProfileMutation = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: (profileId: string) => getProfile(profileId.trim()),
    onSuccess: (data) => {
      setImportedProfile(data);
      setLegacySelections({});
      setShowMissing(false);
    },
    onError: (error) => {
      logger.withError(error).error("Failed to fetch a shared profile");
      setImportedProfile(null);
    },
  });

  const createProfileMutation = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: ({
      profile,
      availableMods,
      sourceProfileId,
    }: {
      profile: SharedProfile;
      availableMods: ModDto[];
      sourceProfileId?: string;
    }) =>
      createProfileFromImport(profile, availableMods, {
        sourceProfileId,
      }),
    onSuccess: (outcome) => {
      if (outcome.failures.length > 0) {
        const { title, summary } = describeImportResult(outcome, t);
        notifyDesktop({ title, body: summary });
        return;
      }
      reportResult(
        "success",
        t("profiles.createSuccess", { profileName: outcome.profileName }),
      );
      handleCancel();
    },
    onError: (error) => {
      if (isGameRunningError(error)) return;
      reportResult("error", t("profiles.createError"), {
        description: getErrorMessage(error),
      });
    },
  });
  const outcome = createProfileMutation.data;
  const result = outcome?.failures.length ? outcome : null;

  const orderedImportedMods = importedProfile
    ? importedProfile.payload.mods
    : [];

  const candidateEntries = importedProfile
    ? orderedImportedMods.flatMap((_, modIndex) =>
        getProfileModCandidateIds(importedProfile, modIndex).map(
          (remoteId) => ({ modIndex, remoteId }),
        ),
      )
    : [];

  const modQueries = useQueries({
    queries: candidateEntries.map(({ remoteId }) => ({
      queryKey: ["mod", remoteId],
      queryFn: () => getMod(remoteId),
      // The preview marks the mods it could not find.
      meta: { skipGlobalErrorHandler: true },
    })),
  });

  const modsLoading = modQueries.some((query) => query.isPending);
  const availableCandidates = orderedImportedMods.map((_, modIndex) =>
    candidateEntries.flatMap((entry, queryIndex) => {
      const mod = modQueries[queryIndex]?.data;
      return entry.modIndex === modIndex && mod
        ? [{ remoteId: entry.remoteId, mod }]
        : [];
    }),
  );
  const ambiguousMods = availableCandidates
    .map((candidates, modIndex) => ({ candidates, modIndex }))
    .filter(({ candidates }) => candidates.length > 1);
  const hasUnresolvedMods = ambiguousMods.some(
    ({ modIndex }) => legacySelections[modIndex] === undefined,
  );
  const resolvedIds = importedProfile
    ? orderedImportedMods.map((mod, modIndex) => {
        const candidates = availableCandidates[modIndex] ?? [];
        if (candidates.length > 1) {
          return legacySelections[modIndex] ?? mod.remoteId;
        }
        return (
          candidates[0]?.remoteId ??
          getProfileModCandidateIds(importedProfile, modIndex)[0] ??
          mod.remoteId
        );
      })
    : [];
  const resolvedProfile = importedProfile
    ? rewriteProfileIdentities(importedProfile, resolvedIds)
    : null;
  const modsData = availableCandidates.flatMap((candidates, modIndex) => {
    const selectedId = resolvedIds[modIndex];
    const selected = candidates.find(
      (candidate) => candidate.remoteId === selectedId,
    );
    return selected ? [selected.mod] : [];
  }) satisfies ModDto[];

  const onSubmit = ({ profileId }: ProfileImportFormData) =>
    fetchProfileMutation.mutate(profileId);

  const handleCancel = () => {
    setImportedProfile(null);
    setLegacySelections({});
    setShowMissing(false);
    fetchProfileMutation.reset();
    createProfileMutation.reset();
    setOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (next) return setOpen(true);
    // Closing mid-import would lose the result while the install carries on.
    if (createProfileMutation.isPending) return;
    if (
      result ||
      fetchProfileMutation.isPending ||
      fetchProfileMutation.isError
    ) {
      handleCancel();
    } else setOpen(false);
  };

  const handleCreateNewProfile = () => {
    if (!resolvedProfile) return;
    if (hasUnresolvedMods) {
      setShowMissing(true);
      return;
    }

    const sourceProfileId = fetchProfileMutation.variables?.trim();

    createProfileMutation.mutate({
      profile: resolvedProfile,
      availableMods: modsData,
      sourceProfileId,
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button disabled={disabled} variant='outline' icon={<ImportIcon />}>
          {t("profiles.import")}
        </Button>
      </DialogTrigger>
      <DialogContent className='sm:max-w-[600px]'>
        {result ? (
          <ImportResultView outcome={result} onDone={handleCancel} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {importedProfile
                  ? t("profiles.importPreview")
                  : t("profiles.import")}
              </DialogTitle>
              <DialogDescription>
                {importedProfile
                  ? t("profiles.importPreviewDescription")
                  : t("profiles.importDescription")}
              </DialogDescription>
            </DialogHeader>

            {importedProfile ? (
              <>
                {ambiguousMods.length > 0 && (
                  <div className='space-y-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3'>
                    <p className='text-sm font-medium'>
                      {t("profiles.legacyIdentityTitle", {
                        defaultValue: "Choose the matching GameBanana item",
                      })}
                    </p>
                    <p className='text-xs text-muted-foreground'>
                      {t("profiles.legacyIdentityDescription", {
                        defaultValue:
                          "This older profile ID exists as both a mod and a sound.",
                      })}
                    </p>
                    {ambiguousMods.map(({ candidates, modIndex }) => {
                      const missing =
                        showMissing && legacySelections[modIndex] === undefined;
                      return (
                        <Select
                          key={candidates
                            .map((candidate) => candidate.remoteId)
                            .join("-")}
                          value={legacySelections[modIndex]}
                          onValueChange={(remoteId) =>
                            setLegacySelections((current) => ({
                              ...current,
                              [modIndex]: remoteId,
                            }))
                          }>
                          <SelectTrigger
                            aria-describedby={
                              missing ? "legacy-identity-error" : undefined
                            }
                            aria-invalid={missing}
                            className={cn(missing && "border-destructive")}>
                            <SelectValue
                              placeholder={t(
                                "profiles.legacyIdentityPlaceholder",
                                {
                                  defaultValue: "Select mod or sound",
                                },
                              )}
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {candidates.map(({ mod, remoteId }) => (
                              <SelectItem key={remoteId} value={remoteId}>
                                {remoteId.startsWith("snd-")
                                  ? t("profiles.submissionTypeSound")
                                  : t("profiles.submissionTypeMod")}
                                : {mod.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      );
                    })}
                    {showMissing && hasUnresolvedMods && (
                      <InlineMessage
                        id='legacy-identity-error'
                        title={t("profiles.legacyIdentityRequired")}
                      />
                    )}
                  </div>
                )}
                <ProfilePreview
                  importedProfile={resolvedProfile ?? importedProfile}
                  modsLoading={modsLoading}
                  modsData={modsData}
                  onCreateNew={handleCreateNewProfile}
                  onCancel={handleCancel}
                  isImporting={createProfileMutation.isPending}
                  importProgress={importProgress}
                />
              </>
            ) : (
              <ProfileImportForm
                onSubmit={onSubmit}
                onCancel={handleCancel}
                isLoading={fetchProfileMutation.isPending}
                failed={fetchProfileMutation.isError}
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
