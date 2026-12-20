import { z } from "zod";
import { assertOwnedWorld } from "./world";

const requestSchema = z.looseObject({
  method: z.string(),
  url: z.string(),
  headers: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
  responseStatus: z.number().optional(),
  body: z.string().optional(),
});
export type SquadsRequest = z.infer<typeof requestSchema>;

/** What the app has asked the world's loopback server so far. */
export const fixtureRequests = async (
  world: string,
): Promise<SquadsRequest[]> => {
  const { configuration } = await assertOwnedWorld(world);
  const response = await fetch(
    `${configuration.endpoints[0].origin}/__control/requests`,
  );
  return z
    .object({ requests: z.array(requestSchema) })
    .parse(await response.json()).requests;
};

export const requestsTo = (
  requests: readonly SquadsRequest[],
  method: string,
  path: string,
): SquadsRequest[] =>
  requests.filter(
    (request) =>
      request.method === method &&
      new URL(request.url, "http://127.0.0.1").pathname === path,
  );
