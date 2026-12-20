import { expect, it, mock } from "bun:test";
import {
  createLoggerContext,
  createMockLogger,
  createWideEvent,
  createWideEventContext,
  runWithWideEvent,
  type WideEvent,
} from "@deadlock-mods/logging";
import { ORPCError, os } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { z } from "zod";
import type { Context } from "@/lib/context";

// Bun keeps the export names of a module's first mock, and other suites mock
// @/lib/logger without wideEventContext; run this suite in its own process.
if (process.env.DMM_HANDLER_OPTIONS_TEST_CHILD !== "1") {
  it("records procedure errors with an isolated logger mock", () => {
    const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, DMM_HANDLER_OPTIONS_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(new TextDecoder().decode(result.stderr)).toContain("1 pass");
    expect(result.exitCode).toBe(0);
  });
} else {
  const wideEventContext = createWideEventContext();
  // The real module reads env.
  mock.module("@/lib/logger", () => ({
    logger: createMockLogger(),
    loggerContext: createLoggerContext(),
    wideEventContext,
    createWideEvent,
    runWithWideEvent,
  }));
  const { createHandlerOptions } = await import("./options");

  const procedure = os.$context<Context>();
  const context: Context = { session: null, clientIp: "127.0.0.1" };

  it("records procedure server errors, not malformed requests or chosen responses", async () => {
    const handler = new RPCHandler(
      {
        fails: procedure.handler(() => {
          throw new Error("database down");
        }),
        badOutput: procedure
          .output(z.object({ id: z.string().min(5) }))
          .handler(() => ({ id: "x" })),
        respondsWith500: procedure.handler(() => {
          throw new ORPCError("INTERNAL_SERVER_ERROR");
        }),
        notFound: procedure.handler(() => {
          throw new ORPCError("NOT_FOUND");
        }),
      },
      createHandlerOptions("/rpc"),
    );
    const requests = [
      { path: "fails", body: "{}" },
      { path: "badOutput", body: "{}" },
      { path: "respondsWith500", body: "{}" },
      { path: "notFound", body: "{}" },
      { path: "fails", body: "{not json" },
    ];

    const recorded: string[] = [];
    for (const { path, body } of requests) {
      const wide: WideEvent = {
        set() {},
        merge() {},
        emit() {},
        fail(error) {
          recorded.push(`${path}: ${String(error)}`);
        },
      };
      await wideEventContext.run(wide, () =>
        handler.handle(
          new Request(`http://localhost/rpc/${path}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
          }),
          { prefix: "/rpc", context },
        ),
      );
    }

    expect(recorded).toEqual([
      "fails: Error: database down",
      "badOutput: Error: Output validation failed",
    ]);
  });
}
