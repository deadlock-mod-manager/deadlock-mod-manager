import { expect, it } from "bun:test";
import { createRedisCache } from "./index";

const bulk = (value: string) => `$${value.length}\r\n${value}\r\n`;

it("clears only the keys in its namespace", async () => {
  const otherKeys = [
    "bull:api-cron-queue:id",
    "rate_limit:servers.list:1.2.3.4",
    "relay-mesh:manifest",
  ];
  const keys = new Set(otherKeys);
  const reply = (command: string, args: string[]) => {
    if (command === "SET") {
      keys.add(args[0]);
    }
    if (command === "SCAN") {
      const prefix = args[args.indexOf("MATCH") + 1].replace(/\*$/, "");
      const matches = [...keys].filter((key) => key.startsWith(prefix));
      return `*2\r\n${bulk("0")}*${matches.length}\r\n${matches.map(bulk).join("")}`;
    }
    if (command === "UNLINK") {
      return `:${args.filter((key) => keys.delete(key)).length}\r\n`;
    }
    return "+OK\r\n";
  };
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data(socket, data) {
        const requests = data
          .toString()
          .split(/^\*\d+\r\n/m)
          .slice(1);
        for (const request of requests) {
          const [command, ...args] = Array.from(
            request.matchAll(/^\$\d+\r\n(.*)\r\n/gm),
            (match) => match[1],
          );
          socket.write(reply(command, args));
        }
      },
    },
  });
  const url = new URL("redis://127.0.0.1");
  url.port = String(server.port);
  const cache = createRedisCache(url.href, { namespace: "feature-flags" });
  try {
    await cache.set("example", true);
    expect(keys.size).toBe(otherKeys.length + 1);
    await cache.clear();
    expect([...keys]).toEqual(otherKeys);
  } finally {
    await cache.disconnect();
    server.stop(true);
  }
});
