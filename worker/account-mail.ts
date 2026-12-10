import type { Context } from "hono";
import { accountMailCopy } from "../shared/account-mail-copy";
import type { Language } from "../shared/contracts";
import { fail, runtimeSettings, sha256, type AppEnv } from "./core";

const linkPaths = {
  activation: "/activate",
  recovery: "/reset-password",
  "confirm-email": "/confirm-email",
} as const;

type AccountMail = { to: string; language: Language; ownerId?: string } & (
  | { kind: "activation" | "recovery"; token: string }
  | { kind: "confirm-email"; username: string; token: string }
  | { kind: "email-changed" | "password-reset" }
);

async function rateLimitDelayMs(response: Response) {
  const seconds = response.headers.get("Retry-After") ?? "1";
  if (!/^\d+$/.test(seconds) || Number(seconds) > 5) return null;
  const error = await response.json<{ name?: string }>().catch(() => null);
  return error?.name === "rate_limit_exceeded" ? Number(seconds) * 1000 : null;
}

export function requireAccountMailConfiguration(c: Context<AppEnv>) {
  if (
    c.env.LOCAL_DEV !== "true" &&
    (!c.env.RESEND_API_KEY || !c.env.EMAIL_FROM)
  )
    fail(503, "CONFIGURATION_ERROR");
}

export async function sendAccountMail(c: Context<AppEnv>, mail: AccountMail) {
  requireAccountMailConfiguration(c);
  const { origin } = runtimeSettings(c);
  const copy = accountMailCopy[mail.language][mail.kind];
  let body: string = copy.body;
  if (mail.kind === "confirm-email")
    body = body.replace("{username}", mail.username.replaceAll(".", "[.]"));
  if ("token" in mail) {
    const url = new URL(linkPaths[mail.kind], origin);
    url.hash = new URLSearchParams({ token: mail.token }).toString();
    body += "\n\n" + url.href;
  }

  if (c.env.LOCAL_DEV === "true") {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO local_email_outbox (recipient, kind, subject, body, user_id)
         SELECT ?1, ?2, ?3, ?4, ?5 WHERE
           (?2 = 'activation' AND EXISTS (SELECT 1 FROM account_email_challenges
              WHERE token_hash = ?6 AND kind = 'activation' AND email_key = lower(?1) AND expires_at > unixepoch()))
           OR (?5 IS NOT NULL AND EXISTS (SELECT 1 FROM users WHERE id = ?5 AND deleted_at IS NULL))`,
      ).bind(
        mail.to,
        mail.kind,
        copy.subject,
        body,
        mail.ownerId ?? null,
        mail.kind === "activation" ? await sha256(mail.token) : null,
      ),
      c.env.DB.prepare(
        "DELETE FROM local_email_outbox WHERE id <= (SELECT MAX(id) - 100 FROM local_email_outbox)",
      ),
    ]);
    return;
  }

  const headers = {
    Authorization: `Bearer ${c.env.RESEND_API_KEY}`,
    "Content-Type": "application/json",
    "Idempotency-Key": crypto.randomUUID(),
  };
  const payload = JSON.stringify({
    from: c.env.EMAIL_FROM,
    to: [mail.to],
    subject: copy.subject,
    text: body,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers,
      body: payload,
    }).catch(() => null);
    if (response?.ok) return;
    if (!response || response.status >= 500) continue;
    if (response.status !== 429 || attempt === 1) break;
    const delay = await rateLimitDelayMs(response);
    if (delay === null) break;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  fail(503, "SERVICE_UNAVAILABLE");
}
