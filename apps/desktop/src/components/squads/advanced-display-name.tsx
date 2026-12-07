import {
  displayNameSchema,
  MAX_DISPLAY_NAME_LENGTH,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { PencilSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useUpdateDisplayName } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { useSquadsSession } from "./squads-session-context";

const NAME_INPUT_ID = "squads-display-name";
const NAME_DESCRIPTION_ID = "squads-display-name-description";

export const AdvancedDisplayName = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const sent = usePersistedStore((state) => state.syncDisplayName);
  const update = useUpdateDisplayName(serverOrigin);
  const [draft, setDraft] = useState<string | null>(null);
  const name = displayNameSchema.safeParse(draft ?? "");

  return (
    <AdvancedRow
      control={
        draft === null && (
          <AdvancedButton
            icon={PencilSimpleIcon}
            id='squads-rename'
            onClick={() => setDraft(sent ?? "")}>
            {t("squads.settings.displayName.rename")}
          </AdvancedButton>
        )
      }
      description={
        draft === null ? sent : t("squads.advanced.displayNameDescription")
      }
      descriptionId={NAME_DESCRIPTION_ID}
      title={t("squads.settings.displayName.title")}>
      {draft !== null && (
        <form
          className='flex gap-2'
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.success) return;
            update.mutate(name.data, { onSuccess: () => setDraft(null) });
          }}>
          <Input
            aria-describedby={NAME_DESCRIPTION_ID}
            aria-label={t("squads.settings.displayName.title")}
            autoComplete='off'
            autoFocus
            className='h-9 min-w-0 flex-1'
            id={NAME_INPUT_ID}
            maxLength={MAX_DISPLAY_NAME_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            value={draft}
          />
          <Button onClick={() => setDraft(null)} type='button' variant='ghost'>
            {t("squads.settings.displayName.cancel")}
          </Button>
          <Button
            disabled={!name.success || name.data === sent || update.isPending}
            type='submit'>
            {t("squads.advanced.saveName")}
          </Button>
        </form>
      )}
    </AdvancedRow>
  );
};
