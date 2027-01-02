import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { AdvancedSwitchRow } from "@/components/squads/advanced-switch-row";
import { classifyFriendError } from "@/lib/squads/friends-api";
import { useSetSharesMods } from "@/lib/squads/use-friends";

export const ModsSharingSwitch = ({ me }: { me: FriendsMeV3 }) => {
  const { t } = useTranslation();
  const update = useSetSharesMods();

  return (
    <AdvancedSwitchRow
      checked={
        (update.isPending ? update.variables : undefined) ?? me.sharesMods
      }
      description={t("friends.mods.shareDescription")}
      disabled={update.isPending}
      divider={false}
      id='toggle-friends-share-mods'
      onCheckedChange={(checked) => update.mutate(checked)}
      snugDescription
      title={t("friends.mods.share")}>
      {update.isError && (
        <InlineMessage
          className='text-xs'
          title={t(`friends.errors.${classifyFriendError(update.error)}`)}
        />
      )}
    </AdvancedSwitchRow>
  );
};
