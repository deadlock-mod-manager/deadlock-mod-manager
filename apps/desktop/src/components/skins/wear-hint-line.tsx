import { HintLine } from "@/components/skins/hint-line";
import { useWearHint } from "@/components/skins/use-wear-hint";
import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { LocalMod } from "@/types/mods";

interface WearHintLineProps {
  hero: string;
  group: HeroModGroup<LocalMod>;
  picker: SkinPicker | null;
}

export const WearHintLine = ({ hero, group, picker }: WearHintLineProps) => (
  <HintLine {...useWearHint(hero, group, picker)} />
);
