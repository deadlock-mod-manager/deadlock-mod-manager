import type {
  PresenceImage,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceCard } from "@/components/settings/game-presence/choice-card";
import { InspectorHeader } from "@/components/settings/game-presence/inspector-header";
import { PresenceArt } from "@/components/settings/game-presence/presence-art";
import { TemplateInput } from "@/components/settings/game-presence/template-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { usePresencePreview } from "@/hooks/use-presence-preview";
import { LOGO_IMAGE_KEY, MAX_IMAGE_LINK } from "@/lib/game-presence/constants";
import {
  isImageLink,
  scopedSettings,
  updateScopedSettings,
} from "@/lib/game-presence/setup";
import type { PresenceImageSlot, PresenceScope } from "@/types/game-presence";

const LINK_INPUT_ID = "game-presence-image-link";
const EDIT_DELAY_MS = 400;
const LARGE_SOURCES = ["default", "hero", "logo", "link"] as const;
const SMALL_SOURCES = ["default", "hero", "logo", "none", "link"] as const;

interface ImageInspectorProps {
  slot: PresenceImageSlot;
  setup: PresenceSetup;
  scope: PresenceScope;
  onChange: (setup: PresenceSetup) => void;
}

export const ImageInspector = ({
  slot,
  setup,
  scope,
  onChange,
}: ImageInspectorProps) => {
  const { t } = useTranslation();
  const settings = scopedSettings(setup, scope);
  const image = slot === "large" ? settings.largeImage : settings.smallImage;
  const hoverText = slot === "large" ? settings.largeText : settings.smallText;
  const url = image.source === "link" ? image.url : "";
  const [lastUrl, setLastUrl] = useState(url);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const checkedUrl = useDebouncedValue(url, EDIT_DELAY_MS).trim();
  const settledSetup = useDebouncedValue(setup, EDIT_DELAY_MS);

  const withImage = (next: PresenceImage, base = setup) =>
    updateScopedSettings(
      base,
      scope,
      slot === "large" ? { largeImage: next } : { smallImage: next },
    );
  const withHoverText = (text: string, base = setup) =>
    updateScopedSettings(
      base,
      scope,
      slot === "large" ? { largeText: text } : { smallText: text },
    );

  const heroArt = usePresencePreview(
    withImage({ source: "hero" }, settledSetup),
    scope,
  ).data;
  const defaults = usePresencePreview(
    withImage({ source: "default" }, settledSetup),
    scope,
  ).data;
  const withoutHoverText = usePresencePreview(
    withHoverText("", settledSetup),
    scope,
  ).data;
  const keyOf = (activity: typeof defaults) =>
    slot === "large" ? activity?.largeImageKey : activity?.smallImageKey;

  const artKeys = {
    default: keyOf(defaults),
    hero: keyOf(heroArt),
    logo: LOGO_IMAGE_KEY,
    none: null,
    link: isImageLink(checkedUrl) ? checkedUrl : null,
  } satisfies Record<PresenceImage["source"], string | null | undefined>;

  const linkError =
    url.trim() === ""
      ? null
      : !isImageLink(url)
        ? t("gamePresence.image.linkInvalid")
        : failedUrl === url.trim()
          ? t("gamePresence.image.linkFailed")
          : null;

  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader
        onUseDefault={() =>
          onChange(withHoverText("", withImage({ source: "default" })))
        }
        title={t(`gamePresence.parts.${slot}Image`)}
      />
      <div className='flex flex-col gap-1.5'>
        {(slot === "large" ? LARGE_SOURCES : SMALL_SOURCES).map((source) => {
          const artKey = artKeys[source];
          return (
            <ChoiceCard
              art={
                artKey ? (
                  <PresenceArt
                    imageKey={artKey}
                    onLoadResult={
                      source === "link"
                        ? (loaded) => setFailedUrl(loaded ? null : artKey)
                        : undefined
                    }
                  />
                ) : (
                  <span className='block size-full rounded-[inherit] border border-border border-dashed' />
                )
              }
              description={t(
                source === "default" && scope.heroCodename !== null
                  ? "gamePresence.image.defaultHeroDescription"
                  : `gamePresence.image.${source}Description`,
              )}
              key={source}
              onSelect={() => {
                if (source === image.source) return;
                if (image.source === "link") setLastUrl(image.url);
                onChange(
                  withImage(
                    source === "link" ? { source, url: lastUrl } : { source },
                  ),
                );
              }}
              selected={image.source === source}
              title={t(`gamePresence.image.${source}`)}
            />
          );
        })}
      </div>
      {image.source === "link" && (
        <div className='space-y-1.5'>
          <Label className='block text-xs leading-4' htmlFor={LINK_INPUT_ID}>
            {t("gamePresence.image.linkLabel")}
          </Label>
          <Input
            aria-describedby={`${LINK_INPUT_ID}-help`}
            aria-invalid={linkError !== null}
            className='h-9 bg-background/70'
            id={LINK_INPUT_ID}
            maxLength={MAX_IMAGE_LINK}
            onChange={(event) => {
              onChange(withImage({ source: "link", url: event.target.value }));
            }}
            placeholder='https://'
            value={url}
          />
          <p
            className={
              linkError
                ? "text-[11px] text-destructive leading-[14px]"
                : "text-[11px] text-muted-foreground leading-[14px]"
            }
            id={`${LINK_INPUT_ID}-help`}
            role={linkError ? "alert" : undefined}>
            {linkError ?? t("gamePresence.image.linkHelp")}
          </p>
        </div>
      )}
      {image.source !== "none" && (
        <TemplateInput
          fallback={
            slot === "large"
              ? withoutHoverText?.largeImageText
              : withoutHoverText?.smallImageText
          }
          label={t("gamePresence.hoverText")}
          onChange={(text) => onChange(withHoverText(text))}
          value={hoverText}
        />
      )}
    </div>
  );
};
