import { expect } from "vitest";
import { SELF } from "cloudflare:test";
import type { Account, AuthResponse } from "../shared/contracts";

export const origin = "http://127.0.0.1";
export const password = "A long synthetic password 42!";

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

export async function register(
  username: string,
  registrationPassword = password,
): Promise<Client> {
  const response = await request("/auth/register", "POST", {
    username,
    email: `${username.toLowerCase()}@example.com`,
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
