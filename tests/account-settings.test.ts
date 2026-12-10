import { expect, it } from "vitest";
import type { Account } from "../shared/contracts";
import { register, request } from "./client";

it("preserves independent profile changes when editors save different fields", async () => {
  const user = await register("SettingsPlayer");
  expect(
    (await request("/account", "PATCH", { locale: "pl-PL" }, user)).status,
  ).toBe(200);
  const profile = await request(
    "/account",
    "PATCH",
    { bio: "Updated bio" },
    user,
  );
  expect(profile.status).toBe(200);
  expect((await profile.json<{ account: Account }>()).account).toMatchObject({
    username: user.account.username,
    locale: "pl-PL",
    bio: "Updated bio",
  });
  const gaming = "/account/gaming";
  expect(
    (
      await request(
        gaming,
        "PUT",
        { role: "igl", languages: ["pl"], availability: ["daytime"] },
        user,
      )
    ).status,
  ).toBe(200);
  const result = await request(
    gaming,
    "PATCH",
    { role: null, languages: [] },
    user,
  );
  expect(result.status).toBe(200);
  expect((await result.json<{ account: Account }>()).account.gaming).toEqual({
    role: null,
    languages: [],
    availability: ["daytime"],
  });
});
