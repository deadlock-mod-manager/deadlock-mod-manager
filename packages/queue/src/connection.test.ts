import { describe, expect, it } from "bun:test";
import IORedis from "ioredis";
import { redisConnectionOptions } from "./connection";

describe("Redis primary recovery", () => {
  for (const message of [
    "READONLY You can't write against a read only replica.",
    "ERR Error running script: @user_script:215: -READONLY You can't write against a read only replica.",
  ]) {
    it(`reconnects and resends a rejected command: ${message}`, async () => {
      let connections = 0;
      const server = Bun.listen<{ connection: number }>({
        hostname: "127.0.0.1",
        port: 0,
        socket: {
          open(socket) {
            socket.data = { connection: ++connections };
          },
          data(socket) {
            socket.write(
              socket.data.connection === 1 ? `-${message}\r\n` : "+PONG\r\n",
            );
          },
        },
      });
      const redis = new IORedis(server.port, "127.0.0.1", {
        ...redisConnectionOptions,
        enableReadyCheck: false,
        disableClientInfo: true,
      });
      try {
        expect(await redis.ping()).toBe("PONG");
        expect(connections).toBe(2);
      } finally {
        redis.disconnect();
        server.stop(true);
      }
    });
  }

  it("does not reconnect or resend unrelated errors", () => {
    const reconnect = redisConnectionOptions.reconnectOnError;
    if (!reconnect) throw new Error("Missing reconnect handler");
    expect(
      reconnect(
        new Error(
          "WRONGTYPE Operation against a key holding the wrong kind of value",
        ),
      ),
    ).toBe(false);
    expect(reconnect(new Error("ERR script failed"))).toBe(false);
  });
});
