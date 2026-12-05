/** The ticked IDs, plus a pasted ID the user has not added yet, so Invite still sends it. */
export const inviteSteamIds = (
  selected: ReadonlySet<string>,
  pastedId: string | null,
  taken: ReadonlySet<string>,
): string[] =>
  pastedId === null || taken.has(pastedId) || selected.has(pastedId)
    ? [...selected]
    : [...selected, pastedId];
