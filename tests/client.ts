import { expect } from "vitest";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { Account, AuthResponse } from "../shared/contracts";
import { mailLink } from "./mail-link";

export const origin = "http://127.0.0.1";
export const password = "A long synthetic password 42!";

export async function legacyPlayer(username: string) {
  const id = crypto.randomUUID();
  const key = username.toLowerCase();
  const hash = await env.PASSWORD_HASHER.getByName("passwords").hash(password);
  await env.DB.prepare(
    "INSERT INTO users (id, username, username_key, email, email_key, password_hash) VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
  )
    .bind(id, username, key, key + "@example.com", hash)
    .run();
  return id;
}

export interface Client {
  account: Account;
  csrf: string;
  cookie: string;
}

export async function request(
  path: string,
  method = "GET",
  data?: unknown,
  client?: Client,
  overrides?: Record<string, string>,
) {
  const headers = new Headers({ Origin: origin, ...overrides });
  if (data !== undefined) headers.set("Content-Type", "application/json");
  if (client) {
    headers.set("Cookie", client.cookie);
    headers.set("x-csrf-token", client.csrf);
  }
  return SELF.fetch(`${origin}/api${path}`, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

export async function emailToken(recipient: string, kind: string) {
  const body = await env.DB.prepare(
    "SELECT body FROM local_email_outbox WHERE recipient = ? COLLATE NOCASE AND kind = ? ORDER BY id DESC LIMIT 1",
  )
    .bind(recipient, kind)
    .first<string>("body");
  if (!body) throw new Error("Expected an account email in the local mailbox");
  const link = mailLink(body);
  expect(link.origin).toBe(origin);
  return link.hash.slice("#token=".length);
}

export async function activationToken(email: string) {
  const response = await request("/auth/register/request", "POST", { email });
  expect(response.status).toBe(202);
  expect(response.headers.has("set-cookie")).toBe(false);
  return emailToken(email, "activation");
}

export async function register(
  username: string,
  registrationPassword = password,
): Promise<Client> {
  const email = `${username.toLowerCase()}@example.com`;
  const response = await request("/auth/register", "POST", {
    username,
    email,
    token: await activationToken(email),
    password: registrationPassword,
    passwordConfirmation: registrationPassword,
    language: "en",
    locale: "en-GB",
    timeZone: "UTC",
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as AuthResponse;
  expect(body.account).not.toBeNull();
  return {
    account: body.account!,
    csrf: body.csrfToken!,
    cookie: response.headers.get("set-cookie")!.split(";")[0],
  };
}

export async function login(
  identifier: string,
  loginPassword = password,
): Promise<Client> {
  const response = await request("/auth/login", "POST", {
    identifier,
    password: loginPassword,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as AuthResponse;
  return {
    account: body.account!,
    csrf: body.csrfToken!,
    cookie: response.headers.get("set-cookie")!.split(";")[0],
  };
}
