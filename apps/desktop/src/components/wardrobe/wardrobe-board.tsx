import { loadoutInput } from "@/lib/squads/use-publish-loadout";
import type { WardrobeMode } from "@/lib/squads/wardrobe";
import {
  wardrobeAudience,
  wardrobeSkinSharing,
} from "@/lib/squads/wardrobe-audience";
import { usePersistedStore } from "@/lib/store";
import { useSkinPicker } from "./use-skin-picker";
import { SkinPickerGrid } from "./skin-picker-grid";
import { SkinPickSummary } from "./skin-pick-summary";
import { useWardrobeSquads } from "./use-wardrobe-squads";
import { WardrobeAudienceCaption } from "./wardrobe-audience-caption";

export const WardrobeBoard = ({
  hero,
  mode,
}: {
  hero: string;
  mode: WardrobeMode;
}) => {
  const picker = useSkinPicker(hero, mode);
  const session = useWardrobeSquads();
  const heroes = usePersistedStore((state) => state.mainHeroes);
  const priorities = usePersistedStore((state) => state.mainPriorities);
  const shareSkins = usePersistedStore((state) => state.shareSkins);
  const look = usePersistedStore((state) => {
    if (!session || !picker) return null;
    if (!picker.wearsSkin) return "defaultLook";
    if (!picker.selected) return null;
    if (!state.shareSkins) return "localOnly";
    return wardrobeSkinSharing(
      loadoutInput(state),
      hero,
      picker.selected.remoteId,
    );
  });
  if (!picker) return null;
  const audience =
    session &&
    look &&
    wardrobeAudience({
      hero,
      roster: { heroes, priorities },
      shareSkins,
      look,
      ...session,
    });
  return (
    <section aria-label={hero} className='flex flex-col gap-4 px-6 py-4'>
      {picker.hasSkins && <SkinPickSummary picker={picker} />}
      <SkinPickerGrid picker={picker} />
      {audience && <WardrobeAudienceCaption audience={audience} hero={hero} />}
    </section>
  );
};
