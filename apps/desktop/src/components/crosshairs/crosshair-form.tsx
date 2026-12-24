import { useShownRef } from "@/hooks/use-shown-ref";
import { describeApplyError } from "./describe-apply-error";
import { analytics } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import type { CrosshairConfig } from "@deadlock-mods/crosshair/types";
import { DEFAULT_CROSSHAIR_CONFIG } from "@deadlock-mods/crosshair/types";
import type { CreateCrosshairDto } from "@deadlock-mods/shared";
import { DeadlockHeroes } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@deadlock-mods/ui/components/command";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@deadlock-mods/ui/components/form";
import { Input } from "@deadlock-mods/ui/components/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Textarea } from "@deadlock-mods/ui/components/textarea";
import {
  Check,
  CheckIcon,
  Download,
  RotateCcwIcon,
  UploadIcon,
} from "@deadlock-mods/ui/icons";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { type FieldValues, type SubmitHandler, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { InlineMessage } from "@/components/shared/inline-message";
import { useAuth } from "@/hooks/use-auth";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import { publishCrosshair } from "@/lib/api-client";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { isTauriError } from "@/types/tauri";
import { usePersistedStore } from "@/lib/store";
import { CrosshairCanvas } from "./crosshair/crosshair-canvas";
import { CrosshairControls } from "./crosshair/crosshair-controls";
import { CROSSHAIR_FORM_KEY } from "./constants";
import { CrosshairApplyError } from "./crosshair-apply-error";
import { CrosshairImportDialog } from "./crosshair-import-dialog";
import { useCrosshairApplyBlocker } from "./use-crosshair-apply-blocker";

const ALL_HEROES = ["Default", ...Object.values(DeadlockHeroes)];

const getHeroButtonLabel = (
  values: string[],
  selectLabel: string,
  selectedLabel: string,
): string => {
  if (values.length === 0) return selectLabel;
  if (values.length === 1) return values[0] ?? selectLabel;
  return `${values.length} ${selectedLabel}`;
};

const toggleHeroSelection = (
  currentValues: string[],
  hero: string,
  isSelected: boolean,
): string[] => {
  if (isSelected) {
    return currentValues.filter((h) => h !== hero);
  }
  return [...currentValues.filter((h) => h !== "Default"), hero];
};

const crosshairFormSchema = z.object({
  name: z
    .string()
    .min(3, "Name must be at least 3 characters")
    .max(50, "Name must be at most 50 characters"),
  description: z
    .string()
    .max(500, "Description must be at most 500 characters")
    .optional(),
  tags: z.array(z.string()).max(10, "Maximum 10 tags allowed").default([]),
  heroes: z
    .array(z.string())
    .min(1, "At least one hero must be selected")
    .max(5, "Maximum 5 heroes allowed"),
  config: z.custom<CrosshairConfig>(),
});

type CrosshairFormValues = z.infer<typeof crosshairFormSchema>;

export const CrosshairForm = () => {
  const { t } = useTranslation();
  const isHeroAvailable = useIsHeroAvailable();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const setActiveCrosshair = usePersistedStore(
    (state) => state.setActiveCrosshair,
  );
  const [tagInput, setTagInput] = useState("");
  const [importDialogOpen, setImportDialogOpen] = useState(false);

  const form = useForm<CrosshairFormValues>({
    // @ts-expect-error - react-hook-form version conflicts
    resolver: zodResolver(crosshairFormSchema),
    defaultValues: {
      name: "",
      description: "",
      tags: [],
      heroes: ["Default"],
      config: DEFAULT_CROSSHAIR_CONFIG,
    },
  });

  const currentConfig = form.watch("config");
  const currentTags = form.watch("tags");

  const handleAddTag = () => {
    const trimmed = tagInput.trim();
    const tags = currentTags || [];
    if (trimmed && !tags.includes(trimmed) && tags.length < 10) {
      form.setValue("tags", [...tags, trimmed]);
      setTagInput("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const tags = currentTags || [];
    form.setValue(
      "tags",
      tags.filter((tag) => tag !== tagToRemove),
    );
  };

  const handleTagInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddTag();
    }
  };

  const applyBlocker = useCrosshairApplyBlocker();
  const shownRef = useShownRef();
  const applyCrosshairMutation = useMutation({
    mutationKey: CROSSHAIR_FORM_KEY,
    mutationFn: async (crosshairConfig: CrosshairConfig) => {
      const attempt = analytics.start("crosshair_apply", {
        entry_point: "editor",
      });
      try {
        await invoke<void>("apply_crosshair_to_autoexec", {
          config: crosshairConfig,
        });
        attempt.finish("completed");
      } catch (error) {
        attempt.finish(
          failureOutcome(isTauriError(error) ? error.kind : undefined),
        );
        throw error;
      }
    },
    meta: {
      skipGlobalErrorHandler: true,
    },
    onSuccess: (_, crosshairConfig) => {
      setActiveCrosshair(crosshairConfig);
      toast.success(t("crosshairs.appliedRestart"));
      queryClient.invalidateQueries({ queryKey: ["autoexec-config"] });
    },
    onError: (error) => {
      logger.errorOnly(error);
      if (shownRef.current) return;
      const { title, description } = describeApplyError(error, t);
      toast.error(title, { description });
    },
  });

  const publishCrosshairMutation = useMutation({
    mutationKey: CROSSHAIR_FORM_KEY,
    mutationFn: (data: CreateCrosshairDto) => publishCrosshair(data),
    meta: {
      skipGlobalErrorHandler: true,
    },
    onSuccess: () => {
      toast.success(t("crosshairs.form.published"));
      queryClient.invalidateQueries({ queryKey: ["crosshairs"] });
      form.reset({
        name: "",
        description: "",
        tags: [],
        heroes: ["Default"],
        config: DEFAULT_CROSSHAIR_CONFIG,
      });
    },
    onError: (error) => {
      logger.errorOnly(error);
      if (!shownRef.current) {
        toast.error(t("crosshairs.form.publishError"), {
          description: getErrorMessage(error),
        });
      }
    },
  });

  const handleApply = () => {
    applyCrosshairMutation.mutate(currentConfig);
  };

  const handleImport = (config: CrosshairConfig) => {
    form.setValue("config", config);
  };

  const onSubmit: SubmitHandler<CrosshairFormValues> = (values) => {
    publishCrosshairMutation.mutate({
      name: values.name.trim(),
      description: values.description?.trim() || undefined,
      config: values.config,
      tags: values.tags || [],
      heroes: values.heroes,
    });
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit as SubmitHandler<FieldValues>)}
        className='flex flex-col gap-6 h-full'>
        <div className='grid grid-cols-1 lg:grid-cols-2 gap-6'>
          <div className='space-y-6 pr-2 overflow-y-auto w-full max-h-[70vh]'>
            <div>
              <CrosshairControls
                config={currentConfig}
                onChange={(newConfig) => form.setValue("config", newConfig)}
              />
            </div>

            <div className='space-y-4'>
              <h3 className='text-lg font-semibold'>
                {t("crosshairs.form.metadata")}
              </h3>

              <FormField
                // @ts-expect-error - react-hook-form version conflicts
                control={form.control}
                name='name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t("crosshairs.form.name")}{" "}
                      <span className='text-destructive'>*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        placeholder={t("crosshairs.form.namePlaceholder")}
                        maxLength={50}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                // @ts-expect-error - react-hook-form version conflicts
                control={form.control}
                name='description'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("crosshairs.form.description")}</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        placeholder={t(
                          "crosshairs.form.descriptionPlaceholder",
                        )}
                        maxLength={500}
                        rows={3}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className='space-y-2'>
                <div className='text-sm font-medium'>
                  {t("crosshairs.form.tags")}{" "}
                  <span className='text-muted-foreground'>
                    (e.g: "streamer", "troll")
                  </span>
                </div>
                <div className='flex gap-2'>
                  <Input
                    id='tags'
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={handleTagInputKeyDown}
                    placeholder={t("crosshairs.form.tagsPlaceholder")}
                    disabled={(currentTags?.length || 0) >= 10}
                  />
                  <Button
                    type='button'
                    onClick={handleAddTag}
                    disabled={
                      !tagInput.trim() || (currentTags?.length || 0) >= 10
                    }>
                    {t("crosshairs.form.addTag")}
                  </Button>
                </div>
                {currentTags && currentTags.length > 0 && (
                  <div className='flex flex-wrap gap-2 mt-2'>
                    {currentTags.map((tag) => (
                      <Badge
                        key={tag}
                        variant='secondary'
                        className='cursor-pointer'
                        onClick={() => handleRemoveTag(tag)}>
                        {tag} ×
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <FormField
                // @ts-expect-error - react-hook-form version conflicts
                control={form.control}
                name='heroes'
                render={({ field }) => {
                  const heroButtonLabel = getHeroButtonLabel(
                    field.value.map((h) =>
                      h === "Default" ? t("crosshairs.form.defaultHero") : h,
                    ),
                    t("crosshairs.form.selectHeroes"),
                    t("crosshairs.form.heroesSelected"),
                  );

                  const handleHeroSelect = (hero: string) => {
                    const isDefault = hero === "Default";
                    const isSelected = field.value.includes(hero);
                    if (isDefault) {
                      field.onChange(["Default"]);
                    } else {
                      const newHeroes = toggleHeroSelection(
                        field.value,
                        hero,
                        isSelected,
                      );
                      field.onChange(
                        newHeroes.length === 0 ? ["Default"] : newHeroes,
                      );
                    }
                  };

                  const handleHeroRemove = (hero: string) => {
                    const newHeroes = field.value.filter((h) => h !== hero);
                    field.onChange(
                      newHeroes.length === 0 ? ["Default"] : newHeroes,
                    );
                  };

                  return (
                    <FormItem>
                      <FormLabel>
                        {t("crosshairs.form.heroes")}{" "}
                        <span className='text-destructive'>*</span>
                      </FormLabel>
                      <Popover>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button
                              variant='outline'
                              role='combobox'
                              className='w-full justify-between'>
                              <span className='truncate'>
                                {heroButtonLabel}
                              </span>
                              <span className='ml-2 opacity-50'>▼</span>
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent align='start' className='w-[400px] p-0'>
                          <Command>
                            <CommandInput
                              placeholder={t("crosshairs.form.searchHeroes")}
                            />
                            <CommandList>
                              <CommandEmpty>
                                {t("crosshairs.form.noHeroesFound")}
                              </CommandEmpty>
                              <CommandGroup>
                                {ALL_HEROES.filter(
                                  (hero) =>
                                    hero === "Default" ||
                                    isHeroAvailable(hero) ||
                                    field.value.includes(hero),
                                ).map((hero) => {
                                  const isSelected = field.value.includes(hero);
                                  const isDefault = hero === "Default";
                                  const canSelect =
                                    isSelected ||
                                    field.value.length < 5 ||
                                    isDefault;

                                  return (
                                    <CommandItem
                                      key={hero}
                                      disabled={!canSelect}
                                      onSelect={() => handleHeroSelect(hero)}>
                                      <HeroIcon
                                        hero={isDefault ? null : hero}
                                      />
                                      <span className='truncate'>
                                        {isDefault
                                          ? t("crosshairs.form.defaultHero")
                                          : hero}
                                      </span>
                                      {isSelected && (
                                        <Check className='ml-auto h-4 w-4 shrink-0' />
                                      )}
                                    </CommandItem>
                                  );
                                })}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                      {field.value.length > 0 && (
                        <div className='flex flex-wrap gap-2 mt-2'>
                          {field.value.map((hero) => (
                            <Badge
                              key={hero}
                              variant='secondary'
                              className='cursor-pointer gap-1.5'
                              onClick={() => handleHeroRemove(hero)}>
                              {hero === "Default" ? (
                                t("crosshairs.form.defaultHero")
                              ) : (
                                <>
                                  <HeroIcon className='h-4 w-4' hero={hero} />
                                  {hero}
                                </>
                              )}{" "}
                              ×
                            </Badge>
                          ))}
                        </div>
                      )}
                      <FormMessage />
                    </FormItem>
                  );
                }}
              />
            </div>
          </div>

          <div className='space-y-4'>
            <div className='sticky top-4'>
              <h3 className='text-lg font-semibold mb-4'>
                {t("crosshairs.form.preview")}
              </h3>
              <div className='bg-zinc-800 rounded-lg overflow-hidden p-4'>
                <CrosshairCanvas config={currentConfig} interactive />
              </div>
            </div>
          </div>
        </div>

        <div className='flex items-center justify-between gap-4'>
          <div className='flex shrink-0 gap-2'>
            <Button
              type='button'
              variant='outline'
              icon={<Download className='h-4 w-4' />}
              onClick={() => setImportDialogOpen(true)}>
              {t("crosshairs.form.import.button")}
            </Button>
            <Button
              type='button'
              variant='outline'
              icon={<RotateCcwIcon className='h-4 w-4' />}
              onClick={() => form.reset()}>
              Reset Crosshair
            </Button>
          </div>
          <div className='min-w-0 flex-1 space-y-1 text-right'>
            {applyBlocker ? (
              <InlineMessage
                className='text-xs'
                title={applyBlocker}
                tone='note'
              />
            ) : (
              applyCrosshairMutation.error && (
                <CrosshairApplyError
                  className='text-xs'
                  error={applyCrosshairMutation.error}
                />
              )
            )}
            {!isAuthenticated && (
              <InlineMessage
                className='text-xs'
                title={t("crosshairs.form.loginRequired")}
                tone='note'
              />
            )}
            {publishCrosshairMutation.error && (
              <InlineMessage
                className='text-xs'
                description={getErrorMessage(publishCrosshairMutation.error)}
                title={t("crosshairs.form.publishError")}
              />
            )}
          </div>
          <div className='flex shrink-0 gap-2'>
            <Button
              type='button'
              variant='secondary'
              icon={<CheckIcon className='h-4 w-4' />}
              disabled={applyBlocker !== null}
              onClick={handleApply}>
              {t("crosshairs.form.apply")}
            </Button>
            <Button
              type='submit'
              icon={<UploadIcon className='h-4 w-4' />}
              disabled={!isAuthenticated || publishCrosshairMutation.isPending}>
              {publishCrosshairMutation.isPending
                ? t("crosshairs.form.publishing")
                : t("crosshairs.form.publish")}
            </Button>
          </div>
        </div>
      </form>
      <CrosshairImportDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        onImport={handleImport}
      />
    </Form>
  );
};
