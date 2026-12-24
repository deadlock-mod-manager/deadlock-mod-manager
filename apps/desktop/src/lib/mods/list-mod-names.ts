import type { ModDto } from "@deadlock-mods/shared";
import type { TFunction } from "i18next";

const NAMED_MODS = 5;

export const listModNames = (mods: ModDto[], t: TFunction) => {
  const names = mods.slice(0, NAMED_MODS).map((mod) => mod.name);
  const more = mods.length - names.length;
  if (more > 0) names.push(t("collections.download.more", { count: more }));
  return names.join(", ");
};
