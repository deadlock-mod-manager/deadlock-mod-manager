import {
  type FriendInvitation,
  MAX_FRIEND_INVITATION_BATCH,
  MAX_SQUAD_MEMBERS,
  type Squad,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { SearchInput } from "@deadlock-mods/ui/components/search-input";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSteamFriends } from "@/hooks/use-steam-friends";
import { inviteSteamIds } from "@/lib/squads/invite-steam-ids";
import { parseSteamProfileReference } from "@/lib/squads/steam-profile-reference";
import { useInviteSteamFriends, useSquadUsers } from "@/lib/squads/use-squads";
import { InviteFriendRow } from "./invite-friend-row";
import { InvitePasteField } from "./invite-paste-field";
import { SentFriendInvitations } from "./sent-friend-invitations";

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
  const friendNames = new Map(
    friendList.map((friend) => [friend.steamId64, friend.name]),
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
  const steamIds = inviteSteamIds(selected, pastedId, taken);
  const room = Math.min(
    MAX_FRIEND_INVITATION_BATCH,
    MAX_SQUAD_MEMBERS - invitations.length,
  );
  const canAdd = steamIds.length > selected.size && selected.size < room;

  const toggle = (friendId: string, checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(friendId);
      else next.delete(friendId);
      return next;
    });

  const addPasted = () => {
    if (pastedId === null || !canAdd) return;
    toggle(pastedId, true);
    setPasted("");
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className='flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-xl'>
        <DialogHeader className='shrink-0 pr-6'>
          <DialogTitle className='break-words leading-snug'>
            {t("squads.inviteFriends.title", { name: squad.name })}
          </DialogTitle>
          <DialogDescription>
            {t("squads.inviteFriends.description")}
          </DialogDescription>
        </DialogHeader>
        <form
          className='flex min-h-0 flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (steamIds.length === 0 || steamIds.length > room) return;
            invite.mutate(steamIds, {
              onSuccess: () => {
                setSelected(new Set());
                setPasted("");
              },
            });
          }}>
          <SentFriendInvitations
            friendNames={friendNames}
            invitations={invitations}
            serverOrigin={serverOrigin}
            squadId={squad.id}
          />
          {candidates.length > 0 && (
            <SearchInput
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("squads.inviteFriends.search")}
              value={query}
            />
          )}
          <ul className='max-h-80 min-h-16 divide-y overflow-y-auto rounded-md border'>
            {added.map((id) => (
              <InviteFriendRow
                checked
                disabled={false}
                key={id}
                name={friendNames.get(id)}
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
            {candidates.length === 0 && added.length === 0 && (
              <li className='px-3 py-2 text-muted-foreground text-sm'>
                {t("squads.inviteFriends.empty")}
              </li>
            )}
          </ul>
          <InvitePasteField
            canAdd={canAdd}
            invalid={pasted.trim() !== "" && pastedId === null}
            onAdd={addPasted}
            onChange={setPasted}
            value={pasted}
          />
          {room <= 0 && (
            <p className='shrink-0 text-muted-foreground text-sm'>
              {t("squads.inviteFriends.full")}
            </p>
          )}
          <DialogFooter className='shrink-0'>
            <Button
              onClick={() => onOpenChange(false)}
              type='button'
              variant='outline'>
              {t("squads.inviteFriends.close")}
            </Button>
            <Button
              disabled={
                steamIds.length === 0 ||
                steamIds.length > room ||
                invite.isPending
              }
              type='submit'>
              {t("squads.inviteFriends.submit", { count: steamIds.length })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
