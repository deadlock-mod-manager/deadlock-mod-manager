import { expect, it } from "bun:test";
import { ConfigurationError } from "@deadlock-mods/common";
import { parseEnv } from "./env";

const ORIGIN = "https://sync.example.com";

const publicUrl = (value: string) => parseEnv({ PUBLIC_URL: value }).PUBLIC_URL;

it("accepts an https origin, or plain http on localhost, as PUBLIC_URL", () => {
  expect(publicUrl("https://Sync.Example.com:443/")).toBe(ORIGIN);
  expect(publicUrl("http://localhost:3010")).toBe("http://localhost:3010");
  expect(publicUrl("http://127.0.0.1:3010/")).toBe("http://127.0.0.1:3010");
  for (const value of [
    "http://sync.example.com",
    "http://localhost.example.com",
    "ftp://sync.example.com",
    `${ORIGIN}/sync`,
    `${ORIGIN}/?mode=open`,
    `${ORIGIN}/#top`,
    "https://user:pass@sync.example.com",
    "sync.example.com",
  ]) {
    expect(() => publicUrl(value)).toThrow(ConfigurationError);
  }
});
