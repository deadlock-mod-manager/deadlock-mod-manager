import {
  createJSONStorage,
  type PersistStorage,
  type StateStorage,
  type StorageValue,
} from "zustand/middleware";
import { shallow } from "zustand/shallow";

/**
 * Saves only when a saved field changed. Persist hands over the state after
 * every change, unsaved ones such as download progress included, and turning
 * all of it into JSON blocks the page for longer the larger the library is.
 */
export const createSnapshotStorage = <S>(
  storage: StateStorage,
): PersistStorage<S> | undefined => {
  const json = createJSONStorage<S>(() => storage);
  if (!json) return undefined;
  let last: StorageValue<S> | undefined;

  return {
    getItem: (name) => {
      last = undefined;
      return json.getItem(name);
    },
    setItem: (name, value) => {
      if (
        last &&
        last.version === value.version &&
        shallow(last.state, value.state)
      ) {
        return;
      }
      last = value;
      void Promise.resolve(json.setItem(name, value)).then((saved) => {
        // Lets the next change, whatever it is, retry a save that failed.
        if (saved === false && last === value) last = undefined;
      });
    },
    removeItem: (name) => {
      last = undefined;
      return json.removeItem(name);
    },
  };
};
