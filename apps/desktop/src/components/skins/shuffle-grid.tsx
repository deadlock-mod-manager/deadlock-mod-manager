import { DefaultSkinCard } from "@/components/skins/default-skin-card";
import { ShuffleBlockNotice } from "@/components/skins/shuffle-block-notice";
import { SkinCard } from "@/components/skins/skin-card";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { shuffleBlock } from "@/lib/mods/skin-randomizer";
import type { LocalMod } from "@/types/mods";

interface ShuffleGridProps {
  hero: string;
  group: HeroModGroup<LocalMod>;
  selection: ShuffleSelection;
  disabled: boolean;
  viewedId: string | null | undefined;
  onView: (mod: LocalMod | null) => void;
  /** Ticks a skin, or null for the default look, in or out. */
  onTick: (remoteId: string | null, included: boolean) => void;
  onRemove: (mod: LocalMod) => void;
  onDelete: (mod: LocalMod) => void;
}

export const ShuffleGrid = ({
  hero,
  group,
  selection,
  disabled,
  viewedId,
  onView,
  onTick,
  onRemove,
  onDelete,
}: ShuffleGridProps) => {
  const shared = {
    hero,
    mode: "shuffle",
    isEquipped: false,
    paused: !selection.skinRandomizerEnabled,
    disabled,
  } as const;
  const defaultIn = selection.randomizerDefaultHeroes[hero] === true;
  return (
    <div className='skin-options grid'>
      <DefaultSkinCard
        {...shared}
        block={null}
        inShuffle={defaultIn}
        isViewed={viewedId === null}
        onActivate={() => onTick(null, !defaultIn)}
        onView={() => onView(null)}
      />
      {group.skins.map((mod) => {
        const block = shuffleBlock(mod);
        const inShuffle =
          block === null && selection.randomizerSkins[mod.remoteId] === true;
        return (
          <SkinCard
            {...shared}
            block={block}
            details={
              block && (
                <ShuffleBlockNotice
                  block={block}
                  mod={mod}
                  onVersionChosen={() => onTick(mod.remoteId, true)}
                />
              )
            }
            inShuffle={inShuffle}
            isViewed={viewedId === mod.remoteId}
            key={mod.remoteId}
            mod={mod}
            onDelete={() => onDelete(mod)}
            onRemove={() => onRemove(mod)}
            onActivate={() => onTick(mod.remoteId, !inShuffle)}
            onView={() => onView(mod)}
          />
        );
      })}
    </div>
  );
};
