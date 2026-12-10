import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { afterEach, expect, it, vi } from "vitest";
import { sendAccountMail } from "../worker/account-mail";
import { sha256, type AppEnv } from "../worker/core";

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

function sendWithResend() {
  return fixture.request(bindings.APP_ORIGIN, { method: "POST" }, bindings);
}

function rateLimitResponse(name: string, retryAfter: string | null) {
  const headers = new Headers();
  if (retryAfter !== null) headers.set("Retry-After", retryAfter);
  return Response.json({ name }, { status: 429, headers });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

it.each([400, 429])(
  "returns a generic failure on provider rejection %i without falling back to local capture",
  async (status) => {
    const outbound = vi.fn(
      async () => new Response("private provider details", { status }),
    );
    vi.stubGlobal("fetch", outbound);
    const response = await sendWithResend();
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("SERVICE_UNAVAILABLE");
    expect(outbound).toHaveBeenCalledTimes(1);
    expect(
      await env.DB.prepare("SELECT COUNT(*) FROM local_email_outbox").first(
        "COUNT(*)",
      ),
    ).toBe(0);
  },
);

it("reuses the same Resend idempotency key after an uncertain delivery", async () => {
  const outbound = vi
    .fn<(url: string, init: RequestInit) => Promise<Response>>()
    .mockRejectedValueOnce(new Error("connection interrupted"))
    .mockResolvedValueOnce(Response.json({ id: "synthetic-message" }));
  vi.stubGlobal("fetch", outbound);
  const response = await sendWithResend();
  expect(response.status).toBe(204);
  expect(outbound).toHaveBeenCalledTimes(2);
  const [first, retry] = outbound.mock.calls.map(([, init]) =>
    new Headers(init.headers).get("Idempotency-Key"),
  );
  expect(first).toBeTruthy();
  expect(retry).toBe(first);
});

it.each([
  ["5", 5000],
  [null, 1000],
] as const)(
  "waits before retrying a Resend rate limit with Retry-After %s",
  async (retryAfter, delay) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const outbound = vi
      .fn<(url: string, init: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        rateLimitResponse("rate_limit_exceeded", retryAfter),
      )
      .mockResolvedValueOnce(Response.json({ id: "synthetic-message" }));
    vi.stubGlobal("fetch", outbound);
    const pending = sendWithResend();
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(outbound).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).status).toBe(204);
    expect(outbound).toHaveBeenCalledTimes(2);
    const [[, first], [, retry]] = outbound.mock.calls;
    expect(new Headers(first.headers).get("Idempotency-Key")).toBeTruthy();
    expect(retry.headers).toEqual(first.headers);
    expect(retry.body).toBe(first.body);
  },
);

it.each([
  ["daily_quota_exceeded", "0"],
  ["monthly_quota_exceeded", "0"],
  ["rate_limit_exceeded", "6"],
  ["rate_limit_exceeded", "-1"],
])("ends delivery on %s with Retry-After %s", async (name, retryAfter) => {
  const outbound = vi.fn(async () => rateLimitResponse(name, retryAfter));
  vi.stubGlobal("fetch", outbound);
  const response = await sendWithResend();
  expect(response.status).toBe(503);
  expect(await response.text()).toBe("SERVICE_UNAVAILABLE");
  expect(outbound).toHaveBeenCalledTimes(1);
});

it("stops after the second transient rate limit", async () => {
  const outbound = vi.fn(async () =>
    rateLimitResponse("rate_limit_exceeded", "0"),
  );
  vi.stubGlobal("fetch", outbound);
  const response = await sendWithResend();
  expect(response.status).toBe(503);
  expect(outbound).toHaveBeenCalledTimes(2);
});

it("captures mail on loopback even when a Resend key exists", async () => {
  await env.DB.prepare(
    "INSERT INTO account_email_challenges(token_hash, kind, email, email_key, expires_at) VALUES (?, 'activation', 'player@example.com', 'player@example.com', unixepoch() + 86400)",
  )
    .bind(await sha256("a".repeat(64)))
    .run();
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
  await env.DB.batch([
    env.DB.prepare("DELETE FROM account_email_challenges"),
    env.DB.prepare("DELETE FROM local_email_outbox"),
    env.DB.prepare(
      "INSERT INTO account_email_challenges(token_hash, kind, email, email_key, expires_at) VALUES (?, 'activation', 'player@example.com', 'player@example.com', unixepoch() + 86400)",
    ).bind(await sha256("b".repeat(64))),
  ]);
  await fixture.request(
    "http://127.0.0.1:5173/",
    { method: "POST" },
    { ...bindings, LOCAL_DEV: "true" },
  );
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS n FROM local_email_outbox").first(
      "n",
    ),
  ).toBe(0);
});
