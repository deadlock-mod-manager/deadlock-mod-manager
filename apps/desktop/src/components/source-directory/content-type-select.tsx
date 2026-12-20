import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { TagIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { TaxonomyContentType } from "@/lib/source-directory/types";
import { contentTypeLabelKey } from "@/lib/source-directory/utils";

const ALL = "all";

interface ContentTypeSelectProps {
  types: TaxonomyContentType[];
  value: string | null;
  onChange: (value: string | null) => void;
}

export const ContentTypeSelect = ({
  types,
  value,
  onChange,
}: ContentTypeSelectProps) => {
  const { t } = useTranslation();
  return (
    <Select
      onValueChange={(next) => onChange(next === ALL ? null : next)}
      value={value ?? ALL}>
      <SelectTrigger
        aria-label={t("sourceDirectory.contentTypeFilter")}
        className='w-fit gap-1'>
        <TagIcon aria-hidden className='mr-1.5 size-4 text-muted-foreground' />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align='end'>
        <SelectGroup>
          <SelectItem value={ALL}>{t("sourceDirectory.allTypes")}</SelectItem>
          {types.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {t(contentTypeLabelKey(id), { defaultValue: name })}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
