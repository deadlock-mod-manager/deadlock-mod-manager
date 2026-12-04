import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { GITHUB_REPO } from "@/lib/constants";
import { setPendingJoin } from "@/lib/squads/pending-join";
import { usePersistedStore } from "@/lib/store";
import { dmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { parseInviteInput } from "@/lib/sync/invite-link";

const SYNC_SERVER_HOSTING_DOCS_URL = `${GITHUB_REPO}/tree/main/apps/sync-server#readme`;
const INPUT_ID = "squads-setup-input";
const ERROR_ID = "squads-setup-error";

export const SquadsSetup = ({
  savedAddressInvalid = false,
}: {
  savedAddressInvalid?: boolean;
}) => {
  const { t } = useTranslation();
  const setSyncServerUrl = usePersistedStore((state) => state.setSyncServerUrl);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(savedAddressInvalid);

  const submit = () => {
    const target = parseInviteInput(draft);
    setInvalid(target === null);
    if (target === null) return;
    if (target.code !== null) {
      setPendingJoin({
        origin: target.origin,
        code: target.code,
        confirmed: true,
      });
    }
    setSyncServerUrl(target.origin);
  };

  return (
    <div className='flex max-w-2xl flex-col gap-3'>
      <section
        aria-labelledby='squads-setup-dmm-title'
        className='flex flex-col items-start gap-2 rounded-lg border border-primary/40 p-4'>
        <h3 className='font-bold text-sm' id='squads-setup-dmm-title'>
          {t("squads.setup.dmmTitle")}
        </h3>
        <p className='text-muted-foreground text-sm'>
          {t("squads.setup.dmmDescription")}
        </p>
        <Button onClick={() => setSyncServerUrl(dmmSquadsOrigin())}>
          {t("squads.setup.dmmUse")}
        </Button>
      </section>
      <p className='font-semibold text-muted-foreground text-xs uppercase tracking-wide'>
        {t("squads.setup.ownServer")}
      </p>
      <form
        className='flex flex-col gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}>
        <Label className='font-bold text-sm' htmlFor={INPUT_ID}>
          {t("squads.setup.label")}
        </Label>
        <div className='flex gap-2'>
          <Input
            aria-describedby={invalid ? ERROR_ID : undefined}
            aria-invalid={invalid}
            autoComplete='off'
            id={INPUT_ID}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
            placeholder='https://sync.example.com/join/…'
            spellCheck={false}
            value={draft}
          />
          <Button disabled={draft.trim() === ""} type='submit'>
            {t("squads.setup.continue")}
          </Button>
        </div>
      </form>
      {invalid && (
        <p className='text-destructive text-sm' id={ERROR_ID} role='alert'>
          {t("squads.setup.invalid")}
        </p>
      )}
      <p className='text-muted-foreground text-sm'>
        {t("squads.setup.noServer")}{" "}
        <Button
          className='h-auto p-0'
          onClick={() => void openUrl(SYNC_SERVER_HOSTING_DOCS_URL)}
          variant='link'>
          {t("squads.setup.learnHosting")}
        </Button>
      </p>
    </div>
  );
};
