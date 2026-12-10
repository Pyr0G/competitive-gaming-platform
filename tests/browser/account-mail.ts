import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { mailLink } from "../mail-link";
import { database } from "./database";

export function inboxLink(email: string, kind: string, origin: string) {
  const rows = JSON.parse(
    database(
      "execute",
      "cgp-local",
      "--json",
      "--command",
      `SELECT body FROM local_email_outbox WHERE recipient = '${email.replaceAll("'", "''")}' AND kind = '${kind.replaceAll("'", "''")}' ORDER BY id DESC LIMIT 1`,
    ),
  );
  const link = mailLink(rows[0].results[0].body);
  expect(link.origin).toBe(origin);
  return link.href;
}

export async function beginSignup(page: Page, email: string, mailTab = page) {
  await page.getByLabel(/^Email address/).fill(email);
  const requested = page.waitForResponse("**/api/auth/register/request");
  await page.getByRole("button", { name: "Send activation link" }).click();
  expect((await requested).status()).toBe(202);
  await mailTab.goto(
    inboxLink(email, "activation", new URL(page.url()).origin),
  );
}

export async function register(
  page: Page,
  username: string,
  password: string,
  email = `${username.toLowerCase()}@example.com`,
  mailTab = page,
) {
  await beginSignup(page, email, mailTab);
  await mailTab.getByLabel(/^Email address/).fill(email);
  await mailTab.getByLabel(/^Username/).fill(username);
  await mailTab.getByLabel(/^Password/).fill(password);
  await mailTab.getByLabel("Confirm password", { exact: true }).fill(password);
  await mailTab
    .getByRole("button", { name: "Create account", exact: true })
    .click();
}

export async function registerUsingApi(
  http: APIRequestContext,
  origin: string,
  username: string,
  password: string,
) {
  const email = `${username.toLowerCase()}@example.com`;
  const headers = { Origin: origin };
  const started = await http.post(`${origin}/api/auth/register/request`, {
    headers,
    data: { email },
  });
  expect(started.status()).toBe(202);
  const token = new URL(inboxLink(email, "activation", origin)).hash.slice(
    "#token=".length,
  );
  return http.post(`${origin}/api/auth/register`, {
    headers,
    data: { token, email, username, password, passwordConfirmation: password },
  });
}
