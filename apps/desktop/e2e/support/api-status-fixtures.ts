import type { FixtureRoute } from "./fixture-server";

// What the API answers while its database is up and Redis is down.
export const apiStatusDegradedRoutes = async () => (): FixtureRoute[] => [
  {
    method: "GET",
    path: "/",
    status: 200,
    body: '{"status":"degraded","db":{"alive":true},"redis":{"alive":false,"configured":true,"error":"connect ECONNREFUSED"},"version":"e2e","spec":"e2e"}',
  },
];
