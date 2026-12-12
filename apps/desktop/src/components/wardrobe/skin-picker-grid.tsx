import { Button } from "@deadlock-mods/ui/components/button";
import { AlertTriangle, RefreshCw, Unplug } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import type { LocalMod } from "@/types/mods";
import type { SkinPicker } from "./use-skin-picker";
import { WardrobeNotice } from "./wardrobe-notice";
import { WardrobeSkinCard } from "./wardrobe-skin-card";

interface SkinPickerGridProps {
  picker: SkinPicker;
  onRemove?: (mod: LocalMod) => void;
  onDelete?: (mod: LocalMod) => void;
}

export const SkinPickerGrid = ({
  picker,
  onRemove,
  onDelete,
}: SkinPickerGridProps) => {
  const { t } = useTranslation();
  const { cards, sources, hasSkins, hero } = picker;
  if (sources.data === null)
    return (
      <WardrobeNotice
        icon={<Unplug />}
        title={t("wardrobe.unmounted.title")}
        description={t("wardrobe.unmounted.description")}
      />
    );
  if (sources.isError)
    return (
      <WardrobeNotice
        icon={<AlertTriangle />}
        title={t("wardrobe.checkFailed.title")}
        description={t("wardrobe.checkFailed.description")}
        action={
          <Button
            icon={<RefreshCw />}
            isLoading={sources.isFetching}
            onClick={() => void sources.refetch()}
            size='sm'>
            {t("wardrobe.checkFailed.action")}
          </Button>
        }
      />
    );
  if (!hasSkins)
    return (
      <p className='text-muted-foreground text-sm'>
        {t("wardrobe.emptyHero.description", { hero })}
      </p>
    );
  return (
    <div className='skin-options grid min-w-0'>
      {cards.map(({ card, mod }) => (
        <WardrobeSkinCard
          card={card}
          key={card.remoteId ?? "default"}
          mod={mod}
          picker={picker}
          onRemove={mod && onRemove ? () => onRemove(mod) : undefined}
          onDelete={mod && onDelete ? () => onDelete(mod) : undefined}
        />
      ))}
    </div>
  );
};
