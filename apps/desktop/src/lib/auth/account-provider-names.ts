import type { AccountProvider } from "@deadlock-mods/shared";

export const ACCOUNT_PROVIDER_NAMES = {
  steam: "Steam",
  discord: "Discord",
  github: "GitHub",
} as const satisfies Record<Exclude<AccountProvider, "credential">, string>;
