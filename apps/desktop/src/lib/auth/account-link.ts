import {
  ACCOUNT_LINK_PAGE,
  type LinkableProvider,
} from "@deadlock-mods/shared/auth";
import { openUrl } from "@tauri-apps/plugin-opener";
import { authOrigin } from "./oidc";

/** Opens the auth site's link page, which only links once the browser is signed in as `userId`. */
export const startAccountLink = async (
  provider: LinkableProvider,
  userId: string,
): Promise<void> => {
  const params = new URLSearchParams({ provider, expect: userId });
  await openUrl(`${authOrigin()}${ACCOUNT_LINK_PAGE}?${params}`);
};
