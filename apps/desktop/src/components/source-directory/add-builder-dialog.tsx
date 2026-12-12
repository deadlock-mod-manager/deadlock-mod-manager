import type { SourceDirectoryEntryDto } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Checkbox } from "@deadlock-mods/ui/components/checkbox";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useBuilderSites } from "@/hooks/use-forge-bridge";
import { useSuggestToDirectory } from "@/hooks/use-source-directory";
import { matchesBuilderEntry } from "@/lib/builder-sites";
import { usePersistedStore } from "@/lib/store";
import type { BuilderSite } from "@/types/generated/BuilderSite";

interface AddBuilderDialogProps {
  entry: SourceDirectoryEntryDto | null;
  onClose: () => void;
  onAdded: () => void;
}

export const AddBuilderDialog = ({
  entry,
  onClose,
  onAdded,
}: AddBuilderDialogProps) => {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [url, setUrl] = useState(entry?.descriptorUrl ?? "");
  const [suggest, setSuggest] = useState(false);
  const suggestToDirectory = useSuggestToDirectory();
  const { data: sites } = useBuilderSites();
  const preview = useMutation({
    networkMode: "always",
    mutationFn: (descriptorUrl: string) =>
      invoke<BuilderSite>("preview_builder_site", { descriptorUrl }),
    meta: { skipGlobalErrorHandler: true },
  });
  const add = useMutation({
    networkMode: "always",
    scope: { id: "builder-access" },
    mutationFn: async (site: BuilderSite) => {
      await invoke("add_builder_site", { preview: site });
      const state = usePersistedStore.getState();
      state.setBuilderGrants(
        state.builderGrants.filter(({ id }) => id !== site.id),
      );
    },
    onSuccess: async (_, site) => {
      if (!entry && suggest && site.descriptorUrl)
        suggestToDirectory.mutate(site.descriptorUrl);
      await client.invalidateQueries({ queryKey: ["builder-sites"] });
      onAdded();
      onClose();
    },
    meta: { skipGlobalErrorHandler: true },
  });
  const site = preview.data;
  const duplicate =
    site &&
    sites?.some(
      (existing) =>
        existing.id === site.id || existing.origins.includes(site.origins[0]),
    );
  const mismatch = site && entry && !matchesBuilderEntry(site, entry);
  const busy = preview.isPending || add.isPending;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("builders.addTitle")}</DialogTitle>
          <DialogDescription>{t("builders.addHint")}</DialogDescription>
        </DialogHeader>
        <form
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || duplicate || mismatch) return;
            if (site && !add.isError) add.mutate(site);
            else {
              add.reset();
              preview.mutate(url.trim());
            }
          }}>
          <div className='space-y-2'>
            <Label htmlFor='builder-url'>{t("modSources.descriptorUrl")}</Label>
            <Input
              id='builder-url'
              type='url'
              required
              readOnly={!!entry}
              disabled={busy}
              placeholder='https://example.org/builder.json'
              spellCheck={false}
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                preview.reset();
                add.reset();
                setSuggest(false);
              }}
            />
          </div>
          {site && (
            <div className='space-y-1 rounded-md border bg-muted/30 p-3 text-sm'>
              <p className='break-words font-medium'>{site.name}</p>
              <p className='break-all font-mono text-xs'>{site.origins[0]}</p>
              <p className='text-muted-foreground'>
                {t("builders.identifier", { id: site.id })}
              </p>
              {site.description && (
                <p className='break-words text-muted-foreground'>
                  {site.description}
                </p>
              )}
            </div>
          )}
          {site && !entry && !duplicate && (
            <div className='flex items-start gap-2'>
              <Checkbox
                id='builder-suggest'
                disabled={busy}
                checked={suggest}
                onCheckedChange={(checked) => setSuggest(checked === true)}
              />
              <Label
                htmlFor='builder-suggest'
                className='flex flex-col items-start gap-1 font-normal'>
                {t("sourceDirectory.suggest")}
                <span className='text-muted-foreground text-xs'>
                  {t("builders.suggestHint")}
                </span>
              </Label>
            </div>
          )}
          {(preview.isError || add.isError || duplicate || mismatch) && (
            <p className='text-destructive text-sm' role='alert'>
              {mismatch
                ? t("builders.mismatch")
                : duplicate
                  ? t("builders.duplicate")
                  : add.isError
                    ? t("builders.addFailed")
                    : t("builders.previewFailed")}
            </p>
          )}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={onClose}
              disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button
              type='submit'
              disabled={busy || !!duplicate || !!mismatch}
              isLoading={busy}>
              {site && !add.isError ? t("builders.add") : t("builders.preview")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
