import { type ReactNode, useMemo } from "react";
import { SquadsSessionContext } from "./squads-session-context";

type SquadsSessionProviderProps = {
  serverOrigin: string;
  steamId: string;
  children: ReactNode;
};

/** Scopes everything under it to one signed-in account on one Squads server. */
export const SquadsSessionProvider = ({
  serverOrigin,
  steamId,
  children,
}: SquadsSessionProviderProps) => {
  const session = useMemo(
    () => ({ serverOrigin, steamId }),
    [serverOrigin, steamId],
  );

  return (
    <SquadsSessionContext.Provider value={session}>
      {children}
    </SquadsSessionContext.Provider>
  );
};
