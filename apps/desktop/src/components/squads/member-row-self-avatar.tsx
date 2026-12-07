import { useOIDCSession } from "@/hooks/use-oidc-session";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { MemberRowAvatar } from "./member-row-avatar";

/** The user's account picture, as the title bar shows it, else their Steam avatar. */
export const MemberRowSelfAvatar = ({
  name,
  steamId,
}: {
  name: string;
  steamId: string;
}) => {
  const { session } = useOIDCSession();
  const picture = session?.user.picture;
  const persona = useSteamPersona(picture ? null : steamId);

  return (
    <MemberRowAvatar
      avatarUrl={picture || persona?.avatarUrl}
      name={name}
      self
    />
  );
};
