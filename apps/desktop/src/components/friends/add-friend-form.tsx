import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { UserPlus } from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseSteamProfileReference } from "@/lib/squads/steam-profile-reference";
import { useSendFriendRequest } from "@/lib/squads/use-friends";

const INPUT_ID = "add-friend-input";
const MESSAGE_ID = "add-friend-message";

type Feedback = "invalid" | "self" | "sent" | "accepted" | "alreadyFriends";

export const AddFriendForm = ({ ownSteamId }: { ownSteamId: string }) => {
  const { t } = useTranslation();
  const send = useSendFriendRequest();
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const submit = () => {
    const steamId = parseSteamProfileReference(draft);
    if (steamId === null) {
      setFeedback("invalid");
      return;
    }
    if (steamId === ownSteamId) {
      setFeedback("self");
      return;
    }
    send.mutate(steamId, {
      onSuccess: ({ result }) => {
        setFeedback(result);
        setDraft("");
      },
    });
  };

  const isError = feedback === "invalid" || feedback === "self";

  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}>
      <Label className='font-semibold text-sm' htmlFor={INPUT_ID}>
        {t("friends.add.label")}
      </Label>
      <div className='flex gap-2'>
        <Input
          aria-describedby={feedback ? MESSAGE_ID : undefined}
          aria-invalid={isError}
          autoComplete='off'
          disabled={send.isPending}
          id={INPUT_ID}
          onChange={(event) => {
            setDraft(event.target.value);
            setFeedback(null);
          }}
          placeholder={t("friends.add.placeholder")}
          spellCheck={false}
          value={draft}
        />
        <Button
          aria-label={t("friends.add.submit")}
          disabled={draft.trim() === "" || send.isPending}
          size='icon'
          title={t("friends.add.submit")}
          type='submit'>
          <UserPlus className='size-4' />
        </Button>
      </div>
      {feedback && (
        <p
          className={
            isError
              ? "text-destructive text-xs"
              : "text-muted-foreground text-xs"
          }
          id={MESSAGE_ID}
          role={isError ? "alert" : "status"}>
          {t(`friends.add.${feedback}`)}
        </p>
      )}
    </form>
  );
};
