import { protectedProcedure } from "../../lib/orpc";
import { requireSquadCaller } from "./squad-caller";
import { squads } from "./repository";

/** A signed-in user who linked a Steam account, as `context.squadCaller`. */
export const squadProcedure = protectedProcedure.use(
  async ({ context, next }) =>
    next({
      context: {
        squadCaller: await requireSquadCaller(squads, context.session.user.id),
      },
    }),
);
