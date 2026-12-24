/** One toast per mod for whether it is on, so the latest result replaces the last one. */
export const modStateToastId = (remoteId: string) => `mod-state:${remoteId}`;
