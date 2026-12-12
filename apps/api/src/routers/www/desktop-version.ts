import { VersionResponseSchema } from "../../validation/www";

export const getDesktopVersion = async () => {
  try {
    const response = await fetch(
      "https://github.com/Stormix/deadlock-modmanager/releases/latest/download/latest.json",
      {
        headers: { Accept: "application/json" },
      },
    );

    if (!response.ok) {
      return { version: "unknown" };
    }

    return VersionResponseSchema.parse(await response.json());
  } catch {
    return { version: "unknown" };
  }
};
