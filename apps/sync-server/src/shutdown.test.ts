import { Database } from "bun:sqlite";
import { expect, it } from "bun:test";
import { stopServer } from "./shutdown";

const serveHeldRequests = (db: Database) => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    fetch: async () => {
      entered.resolve();
      await release.promise;
      return Response.json(
        db.query<{ one: number }, []>("SELECT 1 AS one").get(),
      );
    },
  });
  return { server, entered: entered.promise, release: release.resolve };
};

it("lets an in-flight request finish before closing the database", async () => {
  const db = new Database(":memory:");
  const { server, entered, release } = serveHeldRequests(db);
  const response = fetch(server.url);
  await entered;

  const stopped = stopServer(server, db, 5_000);
  release();
  const res = await response;
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ one: 1 });
  await stopped;
  expect(() => db.query("SELECT 1").get()).toThrow();
});

it("drops requests still running at the deadline, then closes the database", async () => {
  const db = new Database(":memory:");
  const { server, entered } = serveHeldRequests(db);
  const response = fetch(server.url).then(
    () => "answered",
    () => "dropped",
  );
  await entered;

  await stopServer(server, db, 50);
  expect(await response).toBe("dropped");
  expect(() => db.query("SELECT 1").get()).toThrow();
});
