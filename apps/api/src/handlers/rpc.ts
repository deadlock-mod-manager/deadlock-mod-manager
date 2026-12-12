import { RPCHandler } from "@orpc/server/fetch";
import { appRouter } from "@/routers";
import { createHandlerOptions } from "./options";

export const rpcHandler = new RPCHandler(
  appRouter,
  createHandlerOptions("/rpc"),
);
