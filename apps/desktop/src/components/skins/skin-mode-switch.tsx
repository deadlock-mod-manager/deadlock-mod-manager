import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { Shirt, Shuffle } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";

const ITEM =
  "h-8 gap-2 rounded-md px-3 font-semibold text-muted-foreground text-sm";

interface SkinModeSwitchProps {
  inShuffle: boolean;
  /** Off for a hero with no skins to shuffle. */
  canShuffle: boolean;
  disabled: boolean;
  onChange: (inShuffle: boolean) => void;
}

export const SkinModeSwitch = ({
  inShuffle,
  canShuffle,
  disabled,
  onChange,
}: SkinModeSwitchProps) => {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      aria-label={t("skins.mode.label")}
      className='shrink-0 gap-1 rounded-lg bg-muted/70 p-1'
      disabled={disabled}
      onValueChange={(value) => {
        // Radix sends an empty value for a click on the current choice.
        if (value) onChange(value === "shuffle");
      }}
      type='single'
      value={inShuffle ? "shuffle" : "mine"}>
      <ToggleGroupItem
        className={`${ITEM} data-[state=on]:bg-primary data-[state=on]:text-primary-foreground`}
        value='mine'>
        <Shirt className='size-3.5' />
        {t("skins.mode.mine")}
      </ToggleGroupItem>
      <ToggleGroupItem
        className={`${ITEM} data-[state=on]:bg-secondary-foreground data-[state=on]:text-primary-foreground`}
        disabled={!canShuffle}
        value='shuffle'>
        <Shuffle className='size-3.5' />
        {t("skins.mode.shuffle")}
      </ToggleGroupItem>
    </ToggleGroup>
  );
};
