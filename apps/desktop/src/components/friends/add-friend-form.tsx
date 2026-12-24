import {
  type FriendsMeV3,
  MAX_FRIENDS,
  MAX_PENDING_FRIEND_REQUESTS,
  NAME_SEARCH_MIN_LENGTH,
  type SendFriendRequestV3Input,
} from "@deadlock-mods/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  classifyFriendError,
  isSendFeedbackError,
} from "@/lib/squads/friends-api";
import { useResolveSteamProfile } from "@/lib/squads/steam-profile-lookup";
import { useSendFriendRequest } from "@/lib/squads/use-friends";
import { cn } from "@/lib/utils";
import { AddFriendSearch } from "./add-friend-search";
import type { AddFriendFeedback, FriendTarget } from "./add-friend-types";

const MESSAGE_ID = "add-friend-message";

const SUCCESS: ReadonlySet<AddFriendFeedback> = new Set([
  "sent",
  "accepted",
  "alreadyFriends",
]);

const isOwnAccount = (input: SendFriendRequestV3Input, me: FriendsMeV3) =>
  (input.kind === "steam" && input.steamId === me.steamId) ||
  (input.kind === "discordId" && input.discordId === me.discordId) ||
  (input.kind === "discordUsername" && input.username === me.discordUsername);

export const AddFriendForm = ({ me }: { me: FriendsMeV3 }) => {
  const { t } = useTranslation();
  const send = useSendFriendRequest();
  const resolve = useResolveSteamProfile();
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<AddFriendFeedback | null>(null);
  const busy = resolve.isPending || send.isPending;
  const isError = feedback !== null && !SUCCESS.has(feedback);

  const sendTo = (input: SendFriendRequestV3Input) => {
    if (isOwnAccount(input, me)) {
      setFeedback("self");
      return;
    }
    send.mutate(input, {
      onSuccess: ({ result }) => {
        setFeedback(result);
        setDraft("");
      },
      onError: (error) => {
        const kind = classifyFriendError(error);
        if (isSendFeedbackError(kind)) setFeedback(kind);
      },
    });
  };

  const choose = (target: FriendTarget) => {
    if (busy) return;
    if (target.kind !== "steamVanity") {
      sendTo(target);
      return;
    }
    setFeedback(null);
    resolve.mutate(draft, {
      onError: () => setFeedback("lookupFailed"),
      onSuccess: (lookup) => {
        if (lookup.kind === "found") {
          sendTo({ kind: "steam", steamId: lookup.steamId });
          return;
        }
        setFeedback(
          lookup.kind === "unknown"
            ? "unknownVanity"
            : lookup.kind === "signedOut"
              ? "vanitySignIn"
              : "invalid",
        );
      },
    });
  };

  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim() !== "") setFeedback("invalid");
      }}>
      <AddFriendSearch
        describedBy={feedback ? MESSAGE_ID : undefined}
        invalid={isError}
        onChoose={choose}
        onValueChange={(value) => {
          setDraft(value);
          setFeedback(null);
        }}
        value={draft}
      />
      {feedback && (
        <p
          className={cn(
            "text-xs",
            isError ? "text-destructive" : "text-muted-foreground",
          )}
          id={MESSAGE_ID}
          role={isError ? "alert" : "status"}>
          {t(`friends.add.${feedback}`, {
            friends: MAX_FRIENDS,
            requests: MAX_PENDING_FRIEND_REQUESTS,
            minLength: NAME_SEARCH_MIN_LENGTH,
          })}
        </p>
      )}
    </form>
  );
};
