import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { ProviderError } from "@deadlock-mods/common";
import { verifyWithSteam } from "./steam-openid";

afterEach(() => {
  mock.restore();
});

it("asks Steam to check the assertion and accepts only an is_valid:true answer", async () => {
  const steam = spyOn(globalThis, "fetch");
  const fields = { "openid.mode": "id_res", "openid.sig": "c2ln+/=" };

  steam.mockResolvedValueOnce(
    new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"),
  );
  expect(await verifyWithSteam(fields)).toBe(true);
  const [url, init] = steam.mock.calls[0];
  expect(url).toBe("https://steamcommunity.com/openid/login");
  expect(init?.method).toBe("POST");
  expect(String(init?.body)).toBe(
    "openid.mode=check_authentication&openid.sig=c2ln%2B%2F%3D",
  );

  steam.mockResolvedValueOnce(
    new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:false\n"),
  );
  expect(await verifyWithSteam(fields)).toBe(false);

  steam.mockResolvedValueOnce(new Response("busy", { status: 503 }));
  await expect(verifyWithSteam(fields)).rejects.toBeInstanceOf(ProviderError);
});
