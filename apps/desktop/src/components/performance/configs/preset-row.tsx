import { formatDistanceToNow } from "date-fns";
import { useTranslation } from "react-i18next";
import type { PresetListItem } from "@/lib/performance/config-list";
import { ApplyConfigButton } from "./apply-config-button";
import { ConfigRow } from "./config-row";

export const PresetRow = ({
  item,
  active,
}: {
  item: PresetListItem;
  active: boolean;
}) => {
  const { t } = useTranslation();
  const { preset } = item;
  const updated = preset.updatedAt
    ? formatDistanceToNow(new Date(preset.updatedAt), { addSuffix: true })
    : t("performance.configs.sources.bundled");

  return (
    <ConfigRow
      actions={
        <ApplyConfigButton
          config={{ kind: "preset", preset }}
          entryPoint='card'
          rowName={preset.name}
        />
      }
      active={active}
      author={preset.author}
      badge={
        preset.recommended ? t("performance.configs.recommended") : undefined
      }
      configId={item.configId}
      description={preset.blurb}
      name={preset.name}
      tier={item.tier}
      updated={updated}
    />
  );
};
