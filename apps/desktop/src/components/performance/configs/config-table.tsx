import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@deadlock-mods/ui/components/table";
import { useTranslation } from "react-i18next";
import type { ConfigListItem } from "@/lib/performance/config-list";
import { CommunityRow } from "./community-row";
import { PresetRow } from "./preset-row";
import { UserConfigRow } from "./user-config-row";

const ConfigListRow = ({
  item,
  activeConfigId,
}: {
  item: ConfigListItem;
  activeConfigId: string | null;
}) => {
  const applicableId =
    item.kind === "community" ? item.imported?.id : item.configId;
  const active = applicableId === activeConfigId;
  switch (item.kind) {
    case "preset":
      return <PresetRow active={active} item={item} />;
    case "community":
      return <CommunityRow active={active} item={item} />;
    case "user":
      return <UserConfigRow active={active} item={item} />;
  }
};

export const ConfigTable = ({
  items,
  activeConfigId,
}: {
  items: ConfigListItem[];
  activeConfigId: string | null;
}) => {
  const { t } = useTranslation();
  return (
    <Table aria-label={t("performance.tabs.configs")} className='table-fixed'>
      <TableHeader>
        <TableRow className='hover:bg-transparent'>
          <TableHead scope='col' className='pl-3 text-xs'>
            {t("performance.configs.columns.config")}
          </TableHead>
          <TableHead scope='col' className='hidden w-24 text-xs md:table-cell'>
            {t("performance.configs.columns.tier")}
          </TableHead>
          <TableHead scope='col' className='hidden w-40 text-xs lg:table-cell'>
            {t("performance.configs.columns.updated")}
          </TableHead>
          <TableHead scope='col' className='w-44 pr-3 xl:w-52'>
            <span className='sr-only'>{t("common.actions")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <ConfigListRow
            activeConfigId={activeConfigId}
            item={item}
            key={item.configId}
          />
        ))}
      </TableBody>
    </Table>
  );
};
