import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { sendAccountMail } from "../worker/account-mail";
import type { AppEnv } from "../worker/core";

const bindings = {
  ...env,
  LOCAL_DEV: "false",
  APP_ORIGIN: "https://cgp.example",
  EMAIL_FROM: "CGP <accounts@mail.example.com>",
  RESEND_API_KEY: "synthetic-mail-key",
};
const fixture = new Hono<AppEnv>().post("/", async (c) => {
  await sendAccountMail(c, {
    kind: "activation",
    language: "pl",
    to: "player@example.com",
    token: "a".repeat(64),
  });
  return c.body(null, 204);
});

afterEach(() => vi.unstubAllGlobals());

it("sends a localized Resend message using the configured public origin", async () => {
  const outbound = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValue(Response.json({ id: "synthetic-message" }));
  vi.stubGlobal("fetch", outbound);
  const response = await fixture.request(
    "https://proxy.example/",
    { method: "POST" },
    bindings,
  );
  expect(response.status).toBe(204);
  expect(outbound).toHaveBeenCalledTimes(1);
  const [url, init] = outbound.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails");
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("error");
  expect(new Headers(init.headers).get("Authorization")).toBe(
    "Bearer synthetic-mail-key",
  );
  const payload = JSON.parse(String(init.body));
  expect(payload).toMatchObject({
    from: bindings.EMAIL_FROM,
    to: ["player@example.com"],
    subject: "Dokończ zakładanie konta CGP",
    text: expect.stringContaining(
      bindings.APP_ORIGIN + "/activate#token=" + "a".repeat(64),
    ),
  });
  expect(
    await env.DB.prepare("SELECT COUNT(*) FROM local_email_outbox").first(
      "COUNT(*)",
    ),
  ).toBe(0);
});

it("returns a generic failure on provider rejection without falling back to local capture", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () => new Response("private provider details", { status: 429 }),
    ),
  );
  const response = await fixture.request(
    bindings.APP_ORIGIN,
    { method: "POST" },
    bindings,
  );
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("SERVICE_UNAVAILABLE");
  expect(
    await env.DB.prepare("SELECT COUNT(*) FROM local_email_outbox").first(
      "COUNT(*)",
    ),
  ).toBe(0);
});

it("reuses the same Resend idempotency key after an uncertain delivery", async () => {
  const outbound = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockRejectedValueOnce(new Error("connection interrupted"))
    .mockResolvedValueOnce(Response.json({ id: "synthetic-message" }));
  vi.stubGlobal("fetch", outbound);
  const response = await fixture.request(
    bindings.APP_ORIGIN,
    { method: "POST" },
    bindings,
  );
  expect(response.status).toBe(204);
  expect(outbound).toHaveBeenCalledTimes(2);
  const [first, retry] = outbound.mock.calls.map(([, init]) =>
    new Headers(init.headers).get("Idempotency-Key"),
  );
  expect(first).toBeTruthy();
  expect(retry).toBe(first);
});

it("captures mail on loopback even when a Resend key exists", async () => {
  const outbound = vi.fn();
  vi.stubGlobal("fetch", outbound);
  const response = await fixture.request(
    "http://127.0.0.1:5173/",
    { method: "POST" },
    {
      ...bindings,
      LOCAL_DEV: "true",
    },
  );
  expect(response.status).toBe(204);
  expect(outbound).not.toHaveBeenCalled();
  expect(
    await env.DB.prepare("SELECT body FROM local_email_outbox").first("body"),
  ).toContain("http://127.0.0.1:5173/activate#token=");
});
