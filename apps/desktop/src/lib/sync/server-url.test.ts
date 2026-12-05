import { describe, expect, it } from "bun:test";
import { parseSyncServerUrl, syncServerHost } from "./server-url";

describe("parseSyncServerUrl", () => {
  it("returns the normalized origin for https", () => {
    expect(parseSyncServerUrl("https://Sync.Example.com")).toBe(
      "https://sync.example.com",
    );
    expect(parseSyncServerUrl("  https://sync.example.com/  ")).toBe(
      "https://sync.example.com",
    );
    expect(parseSyncServerUrl("https://sync.example.com:8443")).toBe(
      "https://sync.example.com:8443",
    );
  });

  it("allows http only for localhost and 127.0.0.1", () => {
    expect(parseSyncServerUrl("http://localhost:3000")).toBe(
      "http://localhost:3000",
    );
    expect(parseSyncServerUrl("http://127.0.0.1:8080/")).toBe(
      "http://127.0.0.1:8080",
    );
    expect(parseSyncServerUrl("http://sync.example.com")).toBeNull();
    expect(parseSyncServerUrl("http://192.168.1.10:3000")).toBeNull();
  });

  it("rejects paths, queries, hashes and credentials", () => {
    for (const input of [
      "https://sync.example.com/api",
      "https://sync.example.com/?a=1",
      "https://sync.example.com?",
      "https://sync.example.com/#top",
      "https://sync.example.com#",
      "https://user@sync.example.com",
      "https://user:pass@sync.example.com",
    ]) {
      expect(parseSyncServerUrl(input)).toBeNull();
    }
  });

  it("rejects other schemes and non-URLs", () => {
    for (const input of [
      "",
      "   ",
      "sync.example.com",
      "ftp://a.com",
      "ws://localhost",
      "javascript:alert(1)",
    ]) {
      expect(parseSyncServerUrl(input)).toBeNull();
    }
  });
});

describe("syncServerHost", () => {
  it("returns the host of a valid address", () => {
    expect(syncServerHost("https://sync.example.com:8443")).toBe(
      "sync.example.com:8443",
    );
  });

  it.each(["", "not a url", "ftp://sync.example.com", "http://example.com"])(
    "returns null instead of throwing for %p",
    (address) => {
      expect(syncServerHost(address)).toBeNull();
    },
  );
});
