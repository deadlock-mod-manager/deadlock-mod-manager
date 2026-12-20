import { Hono } from "hono";
import { serveStatic } from "hono/bun";

export const createClientRouter = (root: string) => {
  const router = new Hono();

  router.use("/assets/*", serveStatic({ root }));
  router.get("*", (c, next) => {
    c.header("Cache-Control", "no-store");
    return next();
  });
  router.get("/assets/*", (c) => c.notFound());
  router.get("*", serveStatic({ root, path: "index.html" }));

  return router;
};
