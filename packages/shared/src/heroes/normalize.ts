import type { DeadlockHeroes } from "../constants";

export const normalizeHeroKey = (value: string): string => {
  let out = "";
  let pendingSpace = false;

  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      code += 32;
    }
    if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) {
      if (pendingSpace && out.length > 0) {
        out += " ";
      }
      pendingSpace = false;
      out += String.fromCharCode(code);
    } else if (code === 39 || code === 96) {
      // Strip apostrophes and backticks without splitting tokens.
    } else if (code === 38) {
      if (out.length > 0) {
        out += " ";
      }
      out += "and";
      pendingSpace = true;
    } else {
      pendingSpace = true;
    }
  }

  return out;
};

export const isSingleWordDisplayName = (hero: DeadlockHeroes): boolean =>
  !normalizeHeroKey(hero).includes(" ");
