import { Button } from "@deadlock-mods/ui/components/button";
import { formatDistanceToNow } from "date-fns";
import { useTranslation } from "react-i18next";
import {
  type CommunityListItem,
  gameBananaImportSource,
} from "@/lib/performance/config-list";
import { formatCompact } from "@/lib/stats/format";
import { usePerformanceUi } from "../performance-context";
import { ApplyConfigButton } from "./apply-config-button";
import { ConfigRow } from "./config-row";

export const CommunityRow = ({
  item,
  active,
}: {
  item: CommunityListItem;
  active: boolean;
}) => {
  const { t } = useTranslation();
  const { openImport } = usePerformanceUi();
  const { community, imported } = item;
  const updated = community.updatedAt
    ? formatDistanceToNow(new Date(community.updatedAt), { addSuffix: true })
    : t("performance.configs.sources.gamebanana");

  return (
    <ConfigRow
      actions={
        imported ? (
          <ApplyConfigButton
            config={{ kind: "user", config: imported }}
            entryPoint='card'
            rowName={community.name}
          />
        ) : (
          <Button
            aria-label={`${t("performance.configs.downloadAndReview")} ${community.name}`}
            onClick={() => openImport(gameBananaImportSource(community))}
            size='sm'
            variant='outline'>
            {t("performance.configs.downloadAndReview")}
          </Button>
        )
      }
      active={active}
      author={community.author}
      badge={imported ? t("performance.configs.imported") : undefined}
      configId={item.configId}
      description={community.blurb}
      detailsId={imported?.id}
      name={community.name}
      note={t("performance.configs.downloads", {
        count: community.downloads,
        formatted: formatCompact(community.downloads),
      })}
      tier={item.tier}
      updated={updated}
    />
  );
};
