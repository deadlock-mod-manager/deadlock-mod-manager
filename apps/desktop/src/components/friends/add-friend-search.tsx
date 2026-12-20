import { Badge } from "@deadlock-mods/ui/components/badge";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandList,
} from "@deadlock-mods/ui/components/command";
import { Label } from "@deadlock-mods/ui/components/label";
import { DiscordLogoIcon, SteamLogoIcon } from "@phosphor-icons/react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { SteamFriendAvatar } from "@/components/squads/steam-friend-avatar";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { parseFriendIdentifier } from "@/lib/squads/friend-identifier";
import { classifyFriendError } from "@/lib/squads/friends-api";
import { useFriends, useFriendSearch } from "@/lib/squads/use-friends";
import { cn } from "@/lib/utils";
import type { FriendTarget } from "./add-friend-types";
import { FriendTargetIcon } from "./friend-target-icon";
import { FriendTargetItem } from "./friend-target-item";
import { RefreshFriendsButton } from "./refresh-friends-button";
import { SteamFriendTarget } from "./steam-friend-target";

const SEARCH_DEBOUNCE_MS = 700;

const searchErrorKey = (error: Error) => {
  switch (classifyFriendError(error)) {
    case "accountRequired":
      return "friends.add.accountRequired";
    case "rateLimited":
      return "friends.add.searchRateLimited";
    default:
      return "friends.add.searchFailed";
  }
};

type AddFriendSearchProps = {
  value: string;
  invalid: boolean;
  describedBy?: string;
  onValueChange: (value: string) => void;
  onChoose: (target: FriendTarget) => void;
};

/** The list under the field shows exactly who Enter sends the request to. */
export const AddFriendSearch = ({
  value,
  invalid,
  describedBy,
  onValueChange,
  onChoose,
}: AddFriendSearchProps) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const identifier = parseFriendIdentifier(value);
  const searchText = useDebouncedValue(
    identifier.kind === "nameQuery" ? identifier.query : null,
    SEARCH_DEBOUNCE_MS,
  );
  const search = useFriendSearch(searchText);
  const friendIds = new Set(
    useFriends().data?.friends.map((friend) => friend.userId),
  );
  const listOpen = identifier.kind !== "empty" && identifier.kind !== "invalid";
  const searching = identifier.kind === "nameQuery";
  const current = searching && searchText === identifier.query;
  const results = current ? (search.data ?? []) : [];
  const emptyMessage =
    !current || search.isFetching
      ? t("friends.add.searching")
      : search.isError
        ? t(searchErrorKey(search.error))
        : t("friends.add.noResults");
  const send = t("friends.add.send");

  return (
    <div>
      <div className='mb-1 flex items-center justify-between'>
        <Label
          aria-hidden
          className='font-semibold text-sm'
          onClick={() => inputRef.current?.focus()}>
          {t("friends.add.label")}
        </Label>
        <RefreshFriendsButton />
      </div>
      <Command
        className='h-auto gap-2 overflow-visible bg-transparent [&_[cmdk-input-wrapper]]:h-9 [&_[cmdk-input-wrapper]]:rounded-[8px] [&_[cmdk-input-wrapper]]:border [&_[cmdk-input-wrapper]]:border-input [&_[cmdk-input-wrapper]]:bg-background [&_[cmdk-input-wrapper]]:px-[11px] [&_[cmdk-input-wrapper]]:focus-within:border-primary [&_[cmdk-input-wrapper]_svg]:size-3.5 [&_[cmdk-input-wrapper]_svg]:text-muted-foreground [&_[cmdk-input-wrapper]_svg]:opacity-100 [&_[cmdk-input]]:h-full [&_[cmdk-input]]:py-0 [&_[cmdk-input]]:text-[13px]'
        label={t("friends.add.label")}
        shouldFilter={false}
        vimBindings={false}>
        <div
          className={cn(
            invalid &&
              "[&_[cmdk-input-wrapper]]:border-red-400 [&_[cmdk-input-wrapper]]:focus-within:border-red-400",
          )}>
          <CommandInput
            aria-describedby={describedBy}
            aria-invalid={invalid}
            autoComplete='off'
            onKeyDown={(event) => {
              // cmdk would turn Home and End into list jumps; keep them as caret moves.
              if (event.key === "Home" || event.key === "End") {
                event.stopPropagation();
              }
              // cmdk swallows Enter, so submit the form ourselves when no list is showing.
              if (event.key === "Enter" && !listOpen) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            onValueChange={onValueChange}
            placeholder={t("friends.add.placeholder")}
            ref={inputRef}
            spellCheck={false}
            value={value}
          />
        </div>
        {/* cmdk always points the input's aria-controls at the list, so it stays mounted. */}
        <CommandList
          className='rounded-[10px] border bg-background p-1 [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:flex-col [&_[cmdk-list-sizer]]:gap-0.5'
          hidden={!listOpen}>
          {identifier.kind === "steamId" && (
            <SteamFriendTarget
              onSelect={() =>
                onChoose({ kind: "steam", steamId: identifier.steamId })
              }
              steamId={identifier.steamId}
            />
          )}
          {identifier.kind === "steamVanity" && (
            <FriendTargetItem
              detail={t("friends.add.steamProfile")}
              icon={<FriendTargetIcon icon={SteamLogoIcon} />}
              name={identifier.vanity}
              onSelect={() =>
                onChoose({ kind: "steamVanity", vanity: identifier.vanity })
              }
              trailing={send}
              value={`vanity-${identifier.vanity}`}
            />
          )}
          {identifier.kind === "discordId" && (
            <FriendTargetItem
              icon={<FriendTargetIcon icon={DiscordLogoIcon} />}
              name={t("friends.add.discordId", { id: identifier.discordId })}
              onSelect={() =>
                onChoose({ kind: "discordId", discordId: identifier.discordId })
              }
              trailing={send}
              value={`discord-${identifier.discordId}`}
            />
          )}
          {identifier.kind === "discordUsername" && (
            <FriendTargetItem
              icon={<FriendTargetIcon icon={DiscordLogoIcon} />}
              name={t("friends.add.discordUsername", {
                username: identifier.username,
              })}
              onSelect={() =>
                onChoose({
                  kind: "discordUsername",
                  username: identifier.username,
                })
              }
              trailing={send}
              value={`discord-@${identifier.username}`}
            />
          )}
          {searching && (
            <>
              <CommandEmpty className='px-2 py-3 text-center text-muted-foreground text-xs'>
                {emptyMessage}
              </CommandEmpty>
              {results.map((result) => (
                <FriendTargetItem
                  disabled={friendIds.has(result.userId)}
                  icon={
                    <SteamFriendAvatar
                      avatarUrl={result.avatarUrl}
                      className='size-7'
                      name={result.name}
                    />
                  }
                  key={result.userId}
                  name={result.name}
                  onSelect={() =>
                    onChoose({ kind: "user", userId: result.userId })
                  }
                  trailing={
                    friendIds.has(result.userId) ? (
                      <Badge variant='secondary'>
                        {t("friends.add.isFriend")}
                      </Badge>
                    ) : (
                      send
                    )
                  }
                  value={`user-${result.userId}`}
                />
              ))}
              <p className='border-t px-2 pt-2 pb-1 text-muted-foreground text-xs'>
                {t("friends.add.usernameHint")}
              </p>
            </>
          )}
        </CommandList>
        <span className='sr-only' role='status'>
          {searching && results.length === 0 ? emptyMessage : ""}
        </span>
      </Command>
    </div>
  );
};
