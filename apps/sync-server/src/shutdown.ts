import type { Database } from "bun:sqlite";

interface StoppableServer {
  stop: (closeActiveConnections?: boolean) => Promise<void>;
}

/** Lets in-flight requests finish for up to `timeoutMs`, then drops the rest, and closes the database last. */
export const stopServer = async (
  server: StoppableServer,
  db: Database,
  timeoutMs: number,
): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drained = await Promise.race([
    server.stop().then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(resolve, timeoutMs, false);
    }),
  ]);
  clearTimeout(timer);
  if (!drained) await server.stop(true);
  db.close();
};
