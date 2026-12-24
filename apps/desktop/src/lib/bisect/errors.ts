import { RuntimeError } from "@deadlock-mods/common/client-errors";

export class ModSwitchError extends RuntimeError {
  constructor(readonly modName: string) {
    super(`Could not enable ${modName}`);
  }
}

export class RestoreIncompleteError extends RuntimeError {
  constructor(readonly modNames: string[]) {
    super(`Could not restore ${modNames.join(", ")}`);
  }
}

export class GameRunningError extends Error {
  constructor() {
    super("Deadlock started while mods were being switched");
  }
}

export class OutdatedSessionError extends Error {
  constructor() {
    super("The bisect session was saved by an older version");
  }
}

export class ProfileMismatchError extends Error {
  constructor() {
    super("The bisect session belongs to another profile");
  }
}
