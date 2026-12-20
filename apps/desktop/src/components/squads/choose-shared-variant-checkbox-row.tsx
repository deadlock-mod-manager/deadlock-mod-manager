import { Checkbox } from "@deadlock-mods/ui/components/checkbox";
import type { ModFile } from "@/types/mods";
import { VARIANT_CHECKBOX } from "./choose-shared-variant-control-classes";
import { ChooseSharedVariantFileRow } from "./choose-shared-variant-file-row";

type ChooseSharedVariantCheckboxRowProps = {
  file: ModFile;
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export const ChooseSharedVariantCheckboxRow = ({
  file,
  id,
  checked,
  onCheckedChange,
}: ChooseSharedVariantCheckboxRowProps) => (
  <ChooseSharedVariantFileRow
    control={
      <Checkbox
        checked={checked}
        className={VARIANT_CHECKBOX}
        id={id}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      />
    }
    file={file}
    highlighted={false}
    htmlFor={id}
  />
);
