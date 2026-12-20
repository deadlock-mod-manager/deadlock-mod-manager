import { dmmSquadsBackend, isDmmSquadsOrigin } from "./dmm-squads-backend";
import type { SquadsBackend } from "./squads-backend";
import { selfHostedSquadsBackend } from "./sync-client";

const backendFor = (serverOrigin: string): SquadsBackend =>
  isDmmSquadsOrigin(serverOrigin) ? dmmSquadsBackend : selfHostedSquadsBackend;

/** Sends each call to the DMM API or the self-hosted sync server, by the origin it is addressed to. */
export const squadsBackend: SquadsBackend = {
  signIn: (origin) => backendFor(origin).signIn(origin),
  signOut: (origin) => backendFor(origin).signOut(origin),
  loginStatus: (origin) => backendFor(origin).loginStatus(origin),
  info: (origin) => backendFor(origin).info(origin),
  request: (origin, method, route, schema, body) =>
    backendFor(origin).request(origin, method, route, schema, body),
};
