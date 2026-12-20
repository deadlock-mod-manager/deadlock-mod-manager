/** Where a friend's shared skin stands for the user: on their hero, offered and unanswered, accepted and on its way, or waiting on a file choice. */
export type SkinState = "onHero" | "waiting" | "goingOn" | "needsFiles";

/** How a member row removes its member, with the words that confirm it. */
export type MemberRemoval = {
  label: string;
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
};
