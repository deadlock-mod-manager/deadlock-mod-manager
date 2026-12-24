import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { CreatedWorld } from "./world";

const EMBEDDED_PORTRAIT =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Vindicta is the sample hero of the Discord preview, which shows her portrait. */
export const preparePresenceCache = async (world: CreatedWorld) => {
  await writeFile(
    path.join(
      world.configuration.roots.game,
      "game",
      "citadel",
      "hero_presence_cache_v3.json",
    ),
    JSON.stringify({
      hornet: {
        name: "Vindicta",
        hideout_text: "In the Hideout",
        image_url: EMBEDDED_PORTRAIT,
      },
    }),
  );
};
