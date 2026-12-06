import { useTranslation } from "react-i18next";

export const WardrobePickedDot = () => {
  const { t } = useTranslation();
  return (
    <span
      aria-label={t("wardrobe.picked")}
      className='size-2 shrink-0 rounded-full bg-primary shadow-[0_0_0_2px_hsl(var(--background)),0_0_8px_hsl(var(--primary)/0.8)]'
      role='img'
      title={t("wardrobe.picked")}
    />
  );
};
