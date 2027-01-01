const ready = Promise.withResolvers<void>();

// settles once startup has found the game and synced the library
export const libraryReady: Promise<void> = ready.promise;

export const markLibraryReady = (): void => ready.resolve();
