import { DefaultSkinCard } from "@/components/skins/default-skin-card";
import { SkinCard } from "@/components/skins/skin-card";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { LocalMod } from "@/types/mods";

interface WearGridProps {
  hero: string;
  group: HeroModGroup<LocalMod>;
  disabled: boolean;
  /** The skin the 3D preview shows, null for the default look, undefined when closed. */
  viewedId: string | null | undefined;
  onView: (mod: LocalMod | null) => void;
  /** A skin to turn on or off, or null for the default look. */
  onWear: (mod: LocalMod | null) => void;
  onRemove: (mod: LocalMod) => void;
  onDelete: (mod: LocalMod) => void;
}

export const WearGrid = ({
  hero,
  group,
  disabled,
  viewedId,
  onView,
  onWear,
  onRemove,
  onDelete,
}: WearGridProps) => {
  const shared = {
    hero,
    mode: "wear",
    inShuffle: false,
    block: null,
    disabled,
  } as const;
  return (
    <div className='skin-options grid'>
      <DefaultSkinCard
        {...shared}
        isEquipped={group.activeSkins.length === 0}
        isViewed={viewedId === null}
        onView={() => onView(null)}
        onActivate={() => onWear(null)}
      />
      {group.skins.map((mod) => (
        <SkinCard
          {...shared}
          isEquipped={group.activeSkins.includes(mod)}
          isViewed={viewedId === mod.remoteId}
          key={mod.remoteId}
          mod={mod}
          onDelete={() => onDelete(mod)}
          onRemove={() => onRemove(mod)}
          onView={() => onView(mod)}
          onActivate={() => onWear(mod)}
        />
      ))}
    </div>
  );
};
