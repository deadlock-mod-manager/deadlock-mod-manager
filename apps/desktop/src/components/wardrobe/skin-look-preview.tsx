import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@deadlock-mods/ui/components/hover-card";
import { type ReactNode, type SyntheticEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePreviewAssets } from "@/components/foundry/use-preview-assets";
import { PreviewSurface } from "@/components/skins/skin-preview-panel";
import { WardrobeLookImage } from "./wardrobe-look-image";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { useSkinModelPreview } from "@/hooks/use-skin-model-preview";
import type { PreviewSource } from "@/lib/preview-animation";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// The card renders inside the hero's tier menu trigger, so React would hand its presses and keys to that menu too.
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

type SkinLookPreviewProps = {
  hero: string;
  skin: WardrobeSkin | null;
  side?: "left" | "right";
  children: ReactNode;
};

const useWornMod = (skin: WardrobeSkin | null) =>
  usePersistedStore(
    (state) =>
      state.localMods.find((local) => local.remoteId === skin?.remoteId) ??
      null,
  );

const PreviewAssetsWarmup = ({ source }: { source: PreviewSource }) => {
  usePreviewAssets(source, null);
  return null;
};

/** Decodes a look and its first animation ahead of time and keeps them while mounted, so a preview of it opens at once. */
export const SkinModelWarmup = ({
  hero,
  skin,
}: {
  hero: string;
  skin: WardrobeSkin | null;
}) => {
  const preview = useSkinModelPreview(hero, useWornMod(skin));
  return preview.data?.kind === "model" ? (
    <PreviewAssetsWarmup source={preview.data} />
  ) : null;
};

/** The skin's 3D model, or the hero's default model when `skin` is null. */
export const SkinModelPreview = ({
  hero,
  skin,
  stage,
  onReadyChange,
}: {
  hero: string;
  skin: WardrobeSkin | null;
  stage?: boolean;
  onReadyChange?: (ready: boolean) => void;
}) => {
  const { t } = useTranslation();
  const mod = useWornMod(skin);
  const preview = useSkinModelPreview(hero, mod);
  return (
    <PreviewSurface
      hero={hero}
      label={skin?.name ?? t("skins.preview.defaultLabel", { hero })}
      onReadyChange={onReadyChange}
      preview={preview}
      stage={stage}
    />
  );
};

/** A larger look at the shared skin: the 3D model when the Foundry preview is on, else its picture. */
export const SkinLookPreview = ({
  hero,
  skin,
  side = "right",
  children,
}: SkinLookPreviewProps) => {
  const { t } = useTranslation();
  const { shouldBlur: blurred, nsfwSettings } = useNSFWBlur(skin);
  const shouldBlur = blurred && !nsfwSettings.disableBlur;
  // A blurred skin stays behind its blur: the model would show it uncovered.
  const show3d =
    usePersistedStore((state) => state.foundry3dPreviewEnabled) && !shouldBlur;
  const [open, setOpen] = useState(false);
  // A press inside pins the preview: its menus open outside the card, where hover would close it.
  const [pinned, setPinned] = useState(false);
  const close = () => {
    setPinned(false);
    setOpen(false);
  };

  return (
    <HoverCard
      closeDelay={100}
      onOpenChange={(next) => {
        if (next || !pinned) setOpen(next);
      }}
      open={open}
      openDelay={600}>
      {/* A press means the user wants the menu, not the preview. */}
      <HoverCardTrigger asChild onPointerDown={close}>
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        className={cn(
          "flex flex-col overflow-hidden p-0",
          show3d ? "w-[440px]" : "w-72",
        )}
        collisionPadding={16}
        onEscapeKeyDown={close}
        onClick={keepInside}
        onKeyDown={keepInside}
        onPointerDown={(event) => {
          keepInside(event);
          setPinned(true);
        }}
        onPointerDownOutside={close}
        side={side}>
        <div
          className={cn(
            "relative flex items-center justify-center overflow-hidden bg-gradient-to-b from-muted/40 to-background",
            show3d ? "h-[560px]" : "h-96",
          )}>
          {show3d ? (
            <SkinModelPreview hero={hero} skin={skin} />
          ) : (
            <WardrobeLookImage defaultArt='card' hero={hero} mod={skin} />
          )}
        </div>
        <div className='flex flex-col gap-0.5 border-t px-3 py-2'>
          <span className='font-semibold text-sm'>{hero}</span>
          <span className='truncate text-muted-foreground text-xs'>
            {skin?.name ?? t("squads.heroes.mains.defaultLook")}
          </span>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
};
