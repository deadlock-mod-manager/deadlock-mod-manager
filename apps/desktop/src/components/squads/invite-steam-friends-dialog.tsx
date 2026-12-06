import {
  type FriendInvitation,
  MAX_FRIEND_INVITATION_BATCH,
  MAX_SQUAD_MEMBERS,
  type Squad,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import {
  MagnifyingGlassIcon,
  PaperPlaneTiltIcon,
  UserPlusIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSteamFriends } from "@/hooks/use-steam-friends";
import { hasTokens } from "@/lib/auth/token";
import { inviteSteamIds } from "@/lib/squads/invite-steam-ids";
import { useResolveSteamProfile } from "@/lib/squads/steam-profile-lookup";
import {
  parseSteamProfileReference,
  parseSteamVanityName,
} from "@/lib/squads/steam-profile-reference";
import { useInviteSteamFriends, useSquadUsers } from "@/lib/squads/use-squads";
import { cn } from "@/lib/utils";
import { InviteFriendRow } from "./invite-friend-row";
import { InvitePasteField } from "./invite-paste-field";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { SentFriendInvitations } from "./sent-friend-invitations";
import { SQUAD_FIELD_INPUT } from "./squad-dialog-field-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

const FORM_ID = "invite-steam-friends-form";

type InviteSteamFriendsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  squad: Squad;
  invitations: FriendInvitation[];
  steamId: string;
};

export const InviteSteamFriendsDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  squad,
  invitations,
  steamId,
}: InviteSteamFriendsDialogProps) => {
  const { t } = useTranslation();
  const friends = useSteamFriends(steamId);
  const invite = useInviteSteamFriends(serverOrigin, squad.id);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [pasted, setPasted] = useState("");
  const resolve = useResolveSteamProfile(
    t("squads.redesign.e.inviteFriends.lookupFailed"),
  );

  const taken = new Set([
    ...squad.members.map((member) => member.steamId),
    ...invitations.map((invitation) => invitation.steamId),
  ]);
  const friendList = friends.data ?? [];
  const squadUsers = useSquadUsers(
    serverOrigin,
    friendList.map((friend) => friend.steamId64),
    open,
  );
  const usesSquads = new Set(squadUsers.data);
  const friendsById = new Map(
    friendList.map((friend) => [friend.steamId64, friend]),
  );
  const candidates = friendList.filter(
    (friend) => !taken.has(friend.steamId64),
  );
  const candidateIds = new Set(candidates.map((friend) => friend.steamId64));
  const added = [...selected].filter((id) => !candidateIds.has(id));
  const search = query.trim().toLowerCase();
  const visible = candidates.filter((friend) =>
    friend.name.toLowerCase().includes(search),
  );
  const pastedId = parseSteamProfileReference(pasted);
  const pastedVanity = pastedId === null ? parseSteamVanityName(pasted) : null;
  const steamIds = inviteSteamIds(selected, pastedId, taken);
  const room = Math.min(
    MAX_FRIEND_INVITATION_BATCH,
    MAX_SQUAD_MEMBERS - invitations.length,
  );
  const canAdd =
    (pastedVanity !== null || steamIds.length > selected.size) &&
    selected.size < room &&
    !resolve.isPending;
  const pasteError =
    pasted.trim() === ""
      ? null
      : pastedVanity !== null && !hasTokens()
        ? t("squads.redesign.e.inviteFriends.vanitySignIn")
        : pastedId === null && pastedVanity === null
          ? t("squads.redesign.e.inviteFriends.invalidId")
          : resolve.data?.kind === "unknown" && resolve.variables === pasted
            ? t("squads.redesign.e.inviteFriends.unknownName")
            : null;

  const toggle = (friendId: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(friendId);
      else next.delete(friendId);
      return next;
    });

  const addPasted = () => {
    if (!canAdd || pasteError !== null) return;
    resolve.mutate(pasted, {
      onSuccess: (lookup) => {
        if (lookup.kind !== "found") return;
        if (!taken.has(lookup.steamId)) toggle(lookup.steamId, true);
        setPasted("");
      },
    });
  };

  return (
    <SquadPromptDialog
      description={t("squads.inviteFriends.description")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            onClick={() => onOpenChange(false)}
            type='button'
            variant='ghost'>
            {t("squads.inviteFriends.close")}
          </Button>
          <Button
            className={PROMPT_PRIMARY_BUTTON}
            disabled={
              steamIds.length === 0 ||
              steamIds.length > room ||
              invite.isPending
            }
            form={FORM_ID}
            icon={<PaperPlaneTiltIcon className='size-4' />}
            type='submit'>
            {t("squads.inviteFriends.submit", { count: steamIds.length })}
          </Button>
        </>
      }
      icon={<UserPlusIcon />}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.inviteFriends.title", { name: squad.name })}>
      <form
        className='flex flex-col gap-3.5'
        id={FORM_ID}
        onSubmit={(event) => {
          event.preventDefault();
          if (steamIds.length === 0 || steamIds.length > room) return;
          invite.mutate(steamIds, {
            onSuccess: () => {
              setSelected(new Set());
              setPasted("");
              resolve.reset();
            },
          });
        }}>
        {friendList.length > 0 && (
          <div className='relative'>
            <MagnifyingGlassIcon className='pointer-events-none absolute top-[11px] left-3 size-3.5 text-muted-foreground' />
            <Input
              aria-label={t("squads.inviteFriends.search")}
              autoComplete='off'
              className={cn(SQUAD_FIELD_INPUT, "pl-[34px]")}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("squads.inviteFriends.search")}
              type='search'
              value={query}
            />
          </div>
        )}
        <ul className='flex max-h-80 min-h-16 flex-col gap-0.5 overflow-y-auto'>
          {added.map((id) => (
            <InviteFriendRow
              checked
              disabled={false}
              key={id}
              name={friendsById.get(id)?.name}
              onCheckedChange={(checked) => toggle(id, checked)}
              steamId64={id}
            />
          ))}
          {visible.map((friend) => {
            const checked = selected.has(friend.steamId64);
            return (
              <InviteFriendRow
                avatarUrl={friend.avatarUrl}
                checked={checked}
                disabled={!checked && steamIds.length >= room}
                key={friend.steamId64}
                name={friend.name}
                onCheckedChange={(value) => toggle(friend.steamId64, value)}
                steamId64={friend.steamId64}
                usesSquads={usesSquads.has(friend.steamId64)}
              />
            );
          })}
          <SentFriendInvitations
            friends={friendsById}
            invitations={invitations}
            search={search}
            serverOrigin={serverOrigin}
            squadId={squad.id}
          />
          {candidates.length === 0 &&
            added.length === 0 &&
            invitations.length === 0 && (
              <li className='p-2 text-muted-foreground text-sm'>
                {t("squads.inviteFriends.empty")}
              </li>
            )}
        </ul>
        <p className='shrink-0 text-muted-foreground text-xs leading-[1.21]'>
          {t("squads.redesign.e.inviteFriends.firstSignIn")}
        </p>
        <InvitePasteField
          canAdd={canAdd && pasteError === null}
          error={pasteError}
          onAdd={addPasted}
          onChange={(value) => {
            setPasted(value);
            resolve.reset();
          }}
          value={pasted}
        />
        {room <= 0 && (
          <p className='shrink-0 text-muted-foreground text-sm'>
            {t("squads.inviteFriends.full")}
          </p>
        )}
      </form>
    </SquadPromptDialog>
  );
};
