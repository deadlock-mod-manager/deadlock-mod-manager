import { analytics } from "@/lib/analytics";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { zodResolver } from "@hookform/resolvers/zod";
import { FolderOpenIcon, PencilIcon, TrashIcon } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useConfirm } from "@/components/providers/alert-dialog";
import { InlineMessage } from "@/components/shared/inline-message";
import {
  type AutoexecReadonlySection,
  appendPredefinedCommand,
  commandExistsInContent,
  findCommandLineIndex,
  getAutoexecCommandFileComment,
  hasAutoexecLaunchableContent,
  normalizeAutoexecContent,
} from "@/lib/autoexec/autoexec-content";
import type { FlatAutoexecCommand } from "@/lib/autoexec/predefined-commands";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { STALE_TIME_LOCAL } from "@/lib/query-constants";
import { AutoexecCommandLibrary } from "./autoexec/autoexec-command-library";
import { AutoexecEditor } from "./autoexec/autoexec-editor";
import Section from "./section";

interface AutoexecConfig {
  full_content: string;
  editable_content: string;
  readonly_sections: AutoexecReadonlySection[];
}

const getAutoexecConfig = async (): Promise<AutoexecConfig> => {
  return invoke<AutoexecConfig>("get_autoexec_config");
};

const writeAutoexecConfig = (params: {
  fullContent: string;
  readonlySections: AutoexecReadonlySection[];
}) => invoke<AutoexecConfig>("update_autoexec_config", params);

const autoexecSchema = z.object({
  content: z.string(),
});

type AutoexecFormValues = z.infer<typeof autoexecSchema>;

export const AutoexecSettings = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { data: config, isLoading } = useQuery({
    queryKey: ["autoexec-config"],
    queryFn: getAutoexecConfig,
    staleTime: STALE_TIME_LOCAL,
    refetchOnWindowFocus: false,
    retry: 3,
  });

  const form = useForm<AutoexecFormValues>({
    resolver: zodResolver(autoexecSchema),
    defaultValues: {
      content: "",
    },
  });

  const saveMutation = useMutation({
    mutationFn: writeAutoexecConfig,
    onSuccess: async (savedConfig) => {
      analytics.track("autoexec_saved", {
        has_launchable_content: hasAutoexecLaunchableContent(
          savedConfig.full_content,
        ),
      });
      await queryClient.invalidateQueries({ queryKey: ["autoexec-config"] });
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const normalizeMutation = useMutation({
    mutationFn: writeAutoexecConfig,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["autoexec-config"] }),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const { mutate: saveNormalized } = normalizeMutation;

  useEffect(() => {
    if (!config) {
      return;
    }

    const normalizedContent = normalizeAutoexecContent(config.editable_content);

    if (normalizedContent !== config.editable_content) {
      form.reset({ content: normalizedContent });
      saveNormalized({
        fullContent: normalizedContent,
        readonlySections: config.readonly_sections,
      });
      return;
    }

    form.reset({ content: config.editable_content });
  }, [config, form, saveNormalized]);

  const openFolderMutation = useMutation({
    mutationFn: () => invoke("open_autoexec_folder"),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.errorOnly(error);
      toast.error(t("settings.autoexecOpenFolderError"), {
        description: getErrorMessage(error),
      });
    },
  });

  const openEditorMutation = useMutation({
    mutationFn: () => invoke("open_autoexec_editor"),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.errorOnly(error);
      toast.error(t("settings.autoexecOpenEditorError"), {
        description: getErrorMessage(error),
      });
    },
  });

  const clearMutation = useMutation({
    mutationFn: (currentConfig: AutoexecConfig) =>
      writeAutoexecConfig({
        fullContent: "",
        readonlySections: currentConfig.readonly_sections,
      }),
    onSuccess: async (savedConfig) => {
      queryClient.setQueryData<AutoexecConfig>(
        ["autoexec-config"],
        savedConfig,
      );
      form.reset({ content: savedConfig.editable_content });
      await queryClient.invalidateQueries({ queryKey: ["autoexec-config"] });
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const onSubmit = (values: AutoexecFormValues) => {
    if (!config) {
      return;
    }

    normalizeMutation.reset();
    clearMutation.reset();
    saveMutation.mutate({
      fullContent: values.content,
      readonlySections: config.readonly_sections,
    });
  };

  const handleOpenFolder = () => {
    openFolderMutation.mutate();
  };

  const handleOpenEditor = () => {
    openEditorMutation.mutate();
  };

  const handleClear = async () => {
    if (!config) {
      return;
    }

    const confirmed = await confirm({
      title: t("settings.autoexecClearConfirmTitle"),
      body: t("settings.autoexecClearConfirmBody"),
      actionButton: t("settings.autoexecClearConfirmAction"),
      cancelButton: t("common.cancel"),
      tone: "destructive",
    });

    if (!confirmed) {
      return;
    }

    normalizeMutation.reset();
    saveMutation.reset();
    clearMutation.mutate(config);
  };

  const watchedContent = form.watch("content");

  const revealCommand = useCallback((content: string, commandKey: string) => {
    const lineIndex = findCommandLineIndex(content, commandKey);
    if (lineIndex === -1) {
      return;
    }

    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) {
        return;
      }

      const lines = content.split("\n");
      const start = lines
        .slice(0, lineIndex)
        .reduce((offset, line) => offset + line.length + 1, 0);
      const lineHeight = Number.parseFloat(
        getComputedStyle(textarea).lineHeight,
      );

      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(start, start + lines[lineIndex].length);
      textarea.scrollTop =
        lineIndex * lineHeight - textarea.clientHeight / 2 + lineHeight;
    });
  }, []);

  const handleAddCommand = useCallback(
    (command: FlatAutoexecCommand) => {
      if (commandExistsInContent(watchedContent, command.command)) {
        return;
      }

      const description = getAutoexecCommandFileComment(command.id);
      const nextContent = appendPredefinedCommand(
        watchedContent,
        command.command,
        command.value,
        description,
      );

      form.setValue("content", nextContent, { shouldDirty: true });
      revealCommand(nextContent, command.command);
    },
    [form, revealCommand, watchedContent],
  );

  const isDirty = watchedContent !== config?.editable_content;
  const isSaving = saveMutation.isPending || normalizeMutation.isPending;
  const writeError =
    saveMutation.error ?? normalizeMutation.error ?? clearMutation.error;

  if (isLoading) {
    return (
      <Section
        description={t("settings.autoexecDescription")}
        title={t("settings.autoexec")}>
        <div className='flex items-center justify-center py-8'>
          <p className='text-muted-foreground'>{t("common.loading")}</p>
        </div>
      </Section>
    );
  }

  return (
    <Section
      action={
        <div className='flex flex-col items-end gap-1.5'>
          <div className='flex items-center gap-2'>
            {isDirty && (
              <span className='text-xs text-yellow-400'>
                {t("settings.autoexecUnsaved")}
              </span>
            )}
            <Button
              icon={<PencilIcon className='h-4 w-4' />}
              isLoading={openEditorMutation.isPending}
              onClick={handleOpenEditor}
              size='sm'
              type='button'
              variant='outline'>
              {t("settings.openInEditor")}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label={t("settings.openInFolder")}
                  icon={<FolderOpenIcon className='h-4 w-4' />}
                  isLoading={openFolderMutation.isPending}
                  onClick={handleOpenFolder}
                  size='sm'
                  type='button'
                  variant='outline'
                />
              </TooltipTrigger>
              <TooltipContent>{t("settings.openInFolder")}</TooltipContent>
            </Tooltip>
            <Button
              disabled={
                clearMutation.isPending ||
                isSaving ||
                watchedContent.trim().length === 0
              }
              icon={<TrashIcon className='h-4 w-4' />}
              isLoading={clearMutation.isPending}
              onClick={handleClear}
              size='sm'
              type='button'
              variant='outline'>
              {t("settings.autoexecClear")}
            </Button>
            <Button
              disabled={isSaving || clearMutation.isPending || !isDirty}
              isLoading={isSaving}
              onClick={form.handleSubmit(onSubmit)}
              size='sm'
              type='button'>
              {isSaving
                ? t("settings.autoexecSaving")
                : t("settings.saveChanges")}
            </Button>
          </div>
          {writeError ? (
            <InlineMessage
              className='max-w-md text-right'
              description={getErrorMessage(writeError)}
              title={t("settings.autoexecSaveError")}
            />
          ) : (
            saveMutation.isSuccess &&
            !isDirty && (
              <InlineMessage
                className='max-w-md text-right'
                title={t("settings.autoexecSaved")}
                tone='note'
              />
            )
          )}
        </div>
      }
      className='xl:h-full xl:min-h-0'
      description={
        <>
          {t("settings.autoexecDescription")}{" "}
          <Popover>
            <PopoverTrigger className='text-primary underline decoration-dotted underline-offset-4 hover:decoration-solid'>
              {t("settings.autoexecInfoTitle")}
            </PopoverTrigger>
            <PopoverContent align='start' className='w-96 space-y-2 text-sm'>
              <p>{t("settings.autoexecInfoBody1")}</p>
              <p>{t("settings.autoexecInfoBody2")}</p>
            </PopoverContent>
          </Popover>
        </>
      }
      innerClassName='grid min-h-0 flex-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] xl:grid-rows-[minmax(0,1fr)]'
      title={t("settings.autoexec")}>
      <div className='flex h-[420px] min-h-0 flex-col overflow-hidden rounded-md border border-border/40 bg-background/30 xl:h-auto'>
        <div className='flex items-center gap-2 border-border/30 border-b px-3 py-2'>
          <span className='font-mono font-semibold text-sm'>autoexec.cfg</span>
        </div>
        <AutoexecEditor
          onChange={(value) =>
            form.setValue("content", value, { shouldDirty: true })
          }
          readonlySections={config?.readonly_sections ?? []}
          textareaRef={textareaRef}
          value={watchedContent}
        />
      </div>

      <AutoexecCommandLibrary
        content={watchedContent}
        onAddCommand={handleAddCommand}
        onRevealCommand={(command) =>
          revealCommand(watchedContent, command.command)
        }
      />
    </Section>
  );
};
