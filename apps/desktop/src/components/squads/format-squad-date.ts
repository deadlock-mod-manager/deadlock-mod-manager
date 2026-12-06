export const formatSquadDate = (iso: string, language: string): string =>
  new Date(iso).toLocaleString(language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
