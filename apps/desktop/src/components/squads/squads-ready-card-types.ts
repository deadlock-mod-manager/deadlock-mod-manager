export type ReadyTone = "ok" | "info" | "warn" | "busy";

export type ReadyCheck = {
  id: "matchTracking" | "downloads" | "betweenMatches";
  tone: ReadyTone;
  title: string;
  detail: string;
  action?: { label: string; onClick: () => void; disabled?: boolean };
};
