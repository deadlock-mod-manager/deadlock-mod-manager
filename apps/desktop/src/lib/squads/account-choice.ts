import type { FriendsMeV3 } from "@deadlock-mods/shared";

export type AccountChoice = "searchable" | "sharesMods";

/**
 * Takes only the changed choice from the server's answer: answers can arrive out of order, and
 * one for an account the user has since left changes nothing.
 */
export const withChoice = (
  current: FriendsMeV3 | undefined,
  choice: AccountChoice,
  answer: FriendsMeV3,
): FriendsMeV3 | undefined =>
  current?.userId === answer.userId
    ? { ...current, [choice]: answer[choice] }
    : current;
