import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { AdvancedSwitchRow } from "@/components/squads/advanced-switch-row";
import { InlineMessage } from "@/components/shared/inline-message";
import { classifyFriendError } from "@/lib/squads/friends-api";
import { useSetSearchable } from "@/lib/squads/use-friends";

type NameSearchSwitchProps = {
  me: FriendsMeV3;
  /** The account name, which the server uses until a display name is set. */
  userName: string;
};

export const NameSearchSwitch = ({ me, userName }: NameSearchSwitchProps) => {
  const { t } = useTranslation();
  const update = useSetSearchable();

  return (
    <AdvancedSwitchRow
      checked={
        (update.isPending ? update.variables : undefined) ?? me.searchable
      }
      description={t("friends.search.description", {
        name: me.displayName ?? userName,
      })}
      disabled={update.isPending}
      divider={false}
      id='toggle-friends-searchable'
      onCheckedChange={(checked) => update.mutate(checked)}
      snugDescription
      title={t("friends.search.toggle")}>
      {update.isError && (
        <InlineMessage
          className='text-xs'
          title={t(`friends.errors.${classifyFriendError(update.error)}`)}
        />
      )}
    </AdvancedSwitchRow>
  );
};
