/** Month, day and time; the year only when it isn't this year, since squads and invites last hours or days. */
export const formatSquadDate = (iso: string, language: string): string => {
  const date = new Date(iso);
  return date.toLocaleString(language, {
    month: "short",
    day: "numeric",
    year:
      date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};
