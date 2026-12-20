import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { createContext, useContext } from "react";

export type SquadsSession = {
  serverOrigin: string;
  /** The signed-in user's SteamID64. */
  steamId: string;
};

export const SquadsSessionContext = createContext<SquadsSession | null>(null);

export const useSquadsSession = (): SquadsSession => {
  const session = useContext(SquadsSessionContext);
  if (session === null) {
    throw new RuntimeError("useSquadsSession needs a SquadsSessionProvider");
  }
  return session;
};
