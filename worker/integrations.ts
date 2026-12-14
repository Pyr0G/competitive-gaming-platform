import { Buffer } from "node:buffer";
import type { ZodType } from "zod";
import { fail, type Bindings } from "./core";

export const providers = ["faceit", "steam", "riot"] as const;
export type Provider = (typeof providers)[number];
export type ProviderSource = "live" | "sandbox";

export interface ProviderResult<T> {
  data: T;
  source: ProviderSource;
  fetchedAt: string;
}

interface CacheRow {
  source: ProviderSource;
  payload: string;
  fetched_at: string;
  expires_at: string;
}

const maxPayload = 65536;
const retrySeconds = 300;

export function providerKey(env: Bindings, provider: Provider): string | null {
  const value =
    provider === "faceit"
      ? (env.FACEIT_API_KEY ?? env.FACEIT_DATA_API_KEY)
      : provider === "steam"
        ? env.STEAM_API_KEY
        : env.RIOT_API_KEY;
  return value?.trim() || null;
}

export function providerMode(
  env: Bindings,
  provider: Provider,
): ProviderSource {
  return providerKey(env, provider) ? "live" : "sandbox";
}

export async function providerJson(
  url: string,
  init: RequestInit = {},
): Promise<unknown> {
  return JSON.parse(await providerText(url, init));
}

export async function providerText(
  url: string,
  init: RequestInit,
): Promise<string> {
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`Provider request failed with ${response.status}`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxPayload) {
        await reader.cancel();
        throw new Error("Provider response exceeded limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function hashSeed(value: string): number {
  let hash = 2166136261;
  for (const char of value) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededRandom(seed: string): () => number {
  let state = hashSeed(seed) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

async function readCache(db: D1Database, provider: Provider, resource: string) {
  return db
    .prepare(
      "SELECT source, payload, fetched_at, expires_at FROM integration_cache WHERE provider = ? AND resource = ?",
    )
    .bind(provider, resource)
    .first<CacheRow>();
}

async function writeCache(
  db: D1Database,
  provider: Provider,
  resource: string,
  source: ProviderSource,
  payload: string,
  ttlSeconds: number,
) {
  const fetchedAt = new Date();
  await db
    .prepare(
      `INSERT INTO integration_cache (provider, resource, source, payload, fetched_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider, resource) DO UPDATE SET source = excluded.source,
       payload = excluded.payload, fetched_at = excluded.fetched_at, expires_at = excluded.expires_at`,
    )
    .bind(
      provider,
      resource,
      source,
      payload,
      fetchedAt.toISOString(),
      new Date(fetchedAt.getTime() + ttlSeconds * 1000).toISOString(),
    )
    .run();
  return fetchedAt.toISOString();
}

function parseCached<T>(row: CacheRow | null, schema: ZodType<T>) {
  if (!row) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(row.payload));
    return parsed.success
      ? { data: parsed.data, source: row.source, fetchedAt: row.fetched_at }
      : null;
  } catch {
    return null;
  }
}

export async function cachedProvider<T>(
  env: Bindings,
  options: {
    provider: Provider;
    resource: string;
    ttlSeconds: number;
    schema: ZodType<T>;
    live: (key: string) => Promise<T>;
    sandbox: () => T;
    refresh?: boolean | "required";
  },
): Promise<ProviderResult<T>> {
  const { provider, resource, ttlSeconds, schema } = options;
  const key = providerKey(env, provider);
  if (!key) {
    return {
      data: schema.parse(options.sandbox()),
      source: "sandbox",
      fetchedAt: new Date().toISOString(),
    };
  }
  const requireFresh = options.refresh === "required";
  const row = requireFresh ? null : await readCache(env.DB, provider, resource);
  const cached = parseCached(row, schema);
  if (
    cached &&
    row &&
    row.expires_at > new Date().toISOString() &&
    (!options.refresh || cached.source === "sandbox")
  ) {
    return cached;
  }
  let data: T;
  let payload: string;
  try {
    data = schema.parse(await options.live(key));
    payload = JSON.stringify(data);
    if (Buffer.byteLength(payload) > maxPayload)
      throw new Error("Provider payload exceeded limit");
  } catch {
    if (requireFresh) fail(503, "SERVICE_UNAVAILABLE");
    if (cached?.source === "live") {
      await env.DB.prepare(
        `UPDATE integration_cache SET expires_at = MAX(expires_at, ?)
         WHERE provider = ? AND resource = ? AND fetched_at = ? AND source = 'live'`,
      )
        .bind(
          new Date(Date.now() + retrySeconds * 1000).toISOString(),
          provider,
          resource,
          cached.fetchedAt,
        )
        .run();
      return cached;
    }
    const fallback = schema.parse(options.sandbox());
    const fetchedAt = await writeCache(
      env.DB,
      provider,
      resource,
      "sandbox",
      JSON.stringify(fallback),
      retrySeconds,
    );
    return { data: fallback, source: "sandbox", fetchedAt };
  }
  const fetchedAt = await writeCache(
    env.DB,
    provider,
    resource,
    "live",
    payload,
    ttlSeconds,
  );
  return { data, source: "live", fetchedAt };
}

export async function purgeIntegrationCache(db: D1Database) {
  await db
    .prepare(
      `DELETE FROM integration_cache WHERE rowid IN (
        SELECT rowid FROM integration_cache WHERE expires_at < ? ORDER BY expires_at LIMIT 500
      )`,
    )
    .bind(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .run();
}
