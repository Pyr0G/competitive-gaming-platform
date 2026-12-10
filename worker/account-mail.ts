import type { Context } from "hono";
import { accountMailCopy } from "../shared/account-mail-copy";
import type { Language } from "../shared/contracts";
import { fail, runtimeSettings, type AppEnv } from "./core";

const linkPaths = {
  activation: "/activate",
  recovery: "/reset-password",
  "confirm-email": "/confirm-email",
} as const;

type AccountMail = { to: string; language: Language } & (
  | { kind: "activation" | "recovery"; token: string }
  | { kind: "confirm-email"; username: string; token: string }
  | { kind: "email-changed" | "password-reset" }
);

export async function sendAccountMail(c: Context<AppEnv>, mail: AccountMail) {
  const { origin } = runtimeSettings(c);
  const copy = accountMailCopy[mail.language][mail.kind];
  let body: string = copy.body;
  if (mail.kind === "confirm-email")
    body = body.replace("{username}", mail.username);
  if ("token" in mail) {
    const url = new URL(linkPaths[mail.kind], origin);
    url.hash = new URLSearchParams({ token: mail.token }).toString();
    body += "\n\n" + url.href;
  }

  if (c.env.LOCAL_DEV === "true") {
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO local_email_outbox (recipient, kind, subject, body) VALUES (?, ?, ?, ?)",
      ).bind(mail.to, mail.kind, copy.subject, body),
      c.env.DB.prepare(
        "DELETE FROM local_email_outbox WHERE id <= (SELECT MAX(id) - 100 FROM local_email_outbox)",
      ),
    ]);
    return;
  }

  if (!c.env.RESEND_API_KEY || !c.env.EMAIL_FROM)
    fail(503, "CONFIGURATION_ERROR");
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
    if (response && response.status < 500) break;
  }
  fail(503, "SERVICE_UNAVAILABLE");
}
