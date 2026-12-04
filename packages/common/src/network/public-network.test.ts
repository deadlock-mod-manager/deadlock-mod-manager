import { describe, expect, it } from "bun:test";
import { ok } from "neverthrow";
import { isPublicIp, parsePublicHttpsUrl } from "./public-network";

describe("isPublicIp", () => {
  it.each([
    "0.1.2.3",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.0.8",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "fe80::1%eth0",
    "2001::1",
    "2001:db8::1",
    "2002:7f00:1::1",
    "3fff::1",
    "not-an-ip",
  ])("rejects %s", (address) => {
    expect(isPublicIp(address)).toBe(false);
  });

  it.each([
    "172.32.0.1",
    "100.128.0.1",
    "::ffff:1.1.1.1",
    "2606:4700:4700::1111",
  ])("accepts %s", (address) => {
    expect(isPublicIp(address)).toBe(true);
  });
});

describe("parsePublicHttpsUrl", () => {
  it.each([
    "http://mods.example.org/dmm-source.json",
    "https://user:pass@mods.example.org/dmm-source.json",
    "https://LOCALHOST./dmm-source.json",
    "https://api.localhost/dmm-source.json",
    "https://printer.local/dmm-source.json",
    "https://[::1]/dmm-source.json",
  ])("rejects %s", (value) => {
    expect(parsePublicHttpsUrl(value).isErr()).toBe(true);
  });

  it("drops the fragment", () => {
    const parsed = parsePublicHttpsUrl(
      "https://mods.example.org/v1/dmm-source.json#x",
    );
    expect(parsed.map(({ href }) => href)).toEqual(
      ok("https://mods.example.org/v1/dmm-source.json"),
    );
  });
});
