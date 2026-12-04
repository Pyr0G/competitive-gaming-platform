import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Bindings } from "./core";

const issuer = "https://api.faceit.com/auth";
const playerId = z.uuid().transform((value) => value.toLowerCase());
const playerDetails = z.object({
  player_id: playerId,
  nickname: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[^\p{C}/?#]+$/u)
    .refine((value) => value !== "." && value !== ".."),
  games: z
    .object({
      cs2: z
        .object({ skill_level: z.number().int().min(0).max(10).nullish() })
        .nullish(),
    })
    .nullish(),
});

export function faceitConfigured(env: Bindings): boolean {
  return Boolean(
    env.FACEIT_CLIENT_ID && env.FACEIT_CLIENT_SECRET && env.FACEIT_DATA_API_KEY,
  );
}

export function startAuthorization(clientId: string, redirectUri: string) {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.faceit.com/");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    redirect_popup: "true",
    response_type: "code",
    scope: "openid",
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return { authorizationUrl: url.href, state, verifier };
}

export function matchesIssuer(value: string | undefined) {
  return value === undefined || value === issuer;
}

async function providerJson(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("FACEIT request failed");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw new Error("FACEIT response exceeded limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function verifiedPlayerId(
  env: Bindings,
  code: string,
  verifier: string,
  redirectUri: string,
): Promise<string> {
  if (!env.FACEIT_CLIENT_ID || !env.FACEIT_CLIENT_SECRET)
    throw new Error("FACEIT client unavailable");
  const credentials = Buffer.from(
    `${env.FACEIT_CLIENT_ID}:${env.FACEIT_CLIENT_SECRET}`,
  ).toString("base64");
  const token = z
    .object({
      access_token: z.string().min(1).max(16384),
      token_type: z
        .string()
        .regex(/^bearer$/i)
        .optional(),
    })
    .parse(
      await providerJson(`${issuer}/v1/oauth/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${credentials}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          code,
          grant_type: "authorization_code",
          code_verifier: verifier,
          redirect_uri: redirectUri,
        }).toString(),
      }),
    );
  const identity = z.object({ sub: playerId }).parse(
    await providerJson(`${issuer}/v1/resources/userinfo`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    }),
  );
  return identity.sub;
}

export async function fetchPlayerDetails(env: Bindings, id: string) {
  if (!env.FACEIT_DATA_API_KEY) throw new Error("FACEIT data unavailable");
  const details = playerDetails.parse(
    await providerJson(`https://open.faceit.com/data/v4/players/${id}`, {
      headers: { Authorization: `Bearer ${env.FACEIT_DATA_API_KEY}` },
    }),
  );
  if (details.player_id !== id) throw new Error("FACEIT identity mismatch");
  return {
    nickname: details.nickname,
    level: details.games?.cs2?.skill_level || null,
  };
}
