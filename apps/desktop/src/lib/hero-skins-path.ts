export const heroSkinsPath = (hero?: string | null) =>
  hero ? `/skins?${new URLSearchParams({ hero })}` : "/skins";
