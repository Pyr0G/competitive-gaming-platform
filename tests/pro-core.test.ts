import { describe, expect, it, vi } from "vitest";
import {
  applyD1Migrations,
  createScheduledController,
  reset,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { z } from "zod";
import type {
  AdminOverviewResponse,
  PlayerTeamsResponse,
  Post,
  TeamSummary,
} from "../shared/contracts";
import {
  cachedProvider,
  providerMode,
  purgeIntegrationCache,
  seededRandom,
} from "../worker/integrations";
import { legacyPlayer, register, request, type Client } from "./client";
import worker from "../worker/index";

async function admin(username: string) {
  const client = await register(username);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
    .bind(client.account.id)
    .run();
  return client;
}

async function createPost(staff: Client, data: object) {
  return request(
    "/admin/posts",
    "POST",
    { title: "Patch notes", body: "Synthetic update body.", ...data },
    staff,
  );
}

const sample = z.object({ elo: z.number(), nickname: z.string() });

describe("post tags and covers", () => {
  it("preserves existing posts when upgrading from migration 0031", async () => {
    await reset();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 31));
    const authorId = await legacyPlayer("ExistingAuthor");
    await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?")
      .bind(authorId)
      .run();
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO posts (id, author_id, title, body, banner_url) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(id, authorId, "Existing", "News", "https://example.com/banner")
      .run();
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(31));
    const response = await request(`/posts/${id}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      post: {
        id,
        title: "Existing",
        body: "News",
        bannerUrl: "https://example.com/banner",
        tag: "update",
        cover: "hex",
      },
    });
    await purgeIntegrationCache(env.DB);
  });

  it("stores a tag and cover and keeps them on partial edits", async () => {
    const staff = await admin("TagAdmin");
    const created = await createPost(staff, { tag: "patch", cover: "radar" });
    expect(created.status).toBe(201);
    const { post } = (await created.json()) as { post: Post };
    expect(post).toMatchObject({ tag: "patch", cover: "radar" });

    const edited = await request(
      `/admin/posts/${post.id}`,
      "PATCH",
      { title: "Patch notes 2", body: "Edited body." },
      staff,
    );
    expect(edited.status).toBe(200);
    const after = ((await edited.json()) as { post: Post }).post;
    expect(after).toMatchObject({ title: "Patch notes 2", tag: "patch" });

    const listed = await request("/posts");
    const { posts } = (await listed.json()) as { posts: Post[] };
    expect(posts[0]).toMatchObject({ tag: "patch", cover: "radar" });
  });

  it("defaults to an update and rejects unknown tags", async () => {
    const staff = await admin("TagDefault");
    const created = await createPost(staff, {});
    const { post } = (await created.json()) as { post: Post };
    expect(post).toMatchObject({ tag: "update", cover: "hex" });
    const invalid = await createPost(staff, { tag: "rumour" });
    expect(invalid.status).toBe(400);
  });
});

describe("admin overview", () => {
  it("returns counts and sandbox integrations to administrators only", async () => {
    const player = await register("OverviewPlayer");
    const staff = await admin("OverviewAdmin");
    expect(
      (await request("/admin/overview", "GET", undefined, player)).status,
    ).toBe(403);
    expect((await request("/admin/overview")).status).toBe(401);
    const response = await request("/admin/overview", "GET", undefined, staff);
    expect(response.status).toBe(200);
    const overview = (await response.json()) as AdminOverviewResponse;
    expect(overview.players).toBe(2);
    expect(overview.openReports).toBe(0);
    expect(overview.integrations).toEqual([
      { provider: "faceit", mode: "sandbox" },
      { provider: "steam", mode: "sandbox" },
      { provider: "riot", mode: "sandbox" },
    ]);
  });
});

describe("player card teams", () => {
  it("lists approved memberships publicly while restricting pending submissions", async () => {
    const captain = await register("CardCaptain");
    const viewer = await register("CardViewer");
    const staff = await admin("CardAdmin");
    const created = await request(
      "/teams",
      "POST",
      { name: "Card Squad", tag: "CRD" },
      captain,
    );
    const team = ((await created.json()) as { team: TeamSummary }).team;
    const path = `/players/${captain.account.id}/teams`;
    expect(await (await request(path)).json()).toEqual({
      teams: [],
      nextCursor: null,
    });

    const hidden = await request(path, "GET", undefined, viewer);
    expect(((await hidden.json()) as PlayerTeamsResponse).teams).toEqual([]);

    const own = await request(path, "GET", undefined, captain);
    expect(((await own.json()) as PlayerTeamsResponse).teams).toMatchObject([
      { id: team.id, tag: "CRD", role: "captain" },
    ]);

    const { id, name, tag, game, iconPixels, captainId } = team;
    await request(
      `/admin/teams/${id}/approve`,
      "POST",
      { name, tag, game, iconPixels, captainId },
      staff,
    );
    const visible = await request(path, "GET", undefined, viewer);
    const result = await visible.json<PlayerTeamsResponse>();
    expect(result.teams).toHaveLength(1);
    expect(await (await request(path)).json()).toEqual(result);
  });
});

describe("integration adapters", () => {
  it("falls back to deterministic sandbox data without a key", async () => {
    expect(providerMode(env, "steam")).toBe("sandbox");
    let liveCalls = 0;
    const options = {
      provider: "steam" as const,
      resource: "player:alpha",
      ttlSeconds: 60,
      schema: sample,
      live: async () => {
        liveCalls++;
        return { elo: 0, nickname: "live" };
      },
      sandbox: () => ({
        elo: Math.round(seededRandom("alpha")() * 1000),
        nickname: "alpha",
      }),
    };
    const first = await cachedProvider(env, options);
    const second = await cachedProvider(env, options);
    expect(first.source).toBe("sandbox");
    expect(second.data).toEqual(first.data);
    expect(liveCalls).toBe(0);
  });

  it("uses and caches live data when a key is configured", async () => {
    const live = { ...env, RIOT_API_KEY: "synthetic-key" };
    let calls = 0;
    const options = {
      provider: "riot" as const,
      resource: "player:beta",
      ttlSeconds: 60,
      schema: sample,
      live: async (key: string) => {
        calls++;
        expect(key).toBe("synthetic-key");
        return { elo: 1500, nickname: "beta" };
      },
      sandbox: () => ({ elo: 1, nickname: "sandbox" }),
    };
    expect(providerMode(live, "riot")).toBe("live");
    expect((await cachedProvider(env, options)).source).toBe("sandbox");
    const first = await cachedProvider(live, options);
    const second = await cachedProvider(live, options);
    expect(first).toMatchObject({ source: "live", data: { elo: 1500 } });
    expect(second.data).toEqual(first.data);
    expect(await cachedProvider(env, options)).toMatchObject({
      source: "sandbox",
      data: { nickname: "sandbox" },
    });
    expect(calls).toBe(1);
  });

  it("waits five minutes before retrying a failed provider without live data", async () => {
    const configured = { ...env, STEAM_API_KEY: "synthetic-key" };
    const live = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ elo: 2000, nickname: "restored" });
    const options = {
      provider: "steam" as const,
      resource: "player:delta",
      ttlSeconds: 30,
      schema: sample,
      live,
      sandbox: vi.fn(() => ({ elo: 1, nickname: "sandbox" })),
    };
    const fallback = await cachedProvider(configured, options);
    expect(fallback.source).toBe("sandbox");
    expect(await cachedProvider(configured, options)).toEqual(fallback);
    expect(
      await cachedProvider(configured, { ...options, refresh: true }),
    ).toEqual(fallback);
    expect(live).toHaveBeenCalledTimes(1);
    expect(options.sandbox).toHaveBeenCalledTimes(1);
    const expiry = await env.DB.prepare(
      "SELECT expires_at FROM integration_cache WHERE provider = ? AND resource = ?",
    )
      .bind(options.provider, options.resource)
      .first<string>("expires_at");
    expect(Date.parse(expiry!) - Date.parse(fallback.fetchedAt)).toBe(300_000);
    await env.DB.prepare(
      "UPDATE integration_cache SET expires_at = ? WHERE provider = ? AND resource = ?",
    )
      .bind(new Date(0).toISOString(), options.provider, options.resource)
      .run();
    expect((await cachedProvider(configured, options)).source).toBe("live");
    expect(live).toHaveBeenCalledTimes(2);
  });

  it("keeps stale live data when the provider fails", async () => {
    const live = { ...env, FACEIT_API_KEY: "synthetic-key" };
    const base = {
      provider: "faceit" as const,
      resource: "player:gamma",
      ttlSeconds: 60,
      schema: sample,
      sandbox: () => ({ elo: 1, nickname: "sandbox" }),
    };
    const previous = await cachedProvider(live, {
      ...base,
      ttlSeconds: 0,
      live: async () => ({ elo: 2100, nickname: "gamma" }),
    });
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    const failed = await cachedProvider(live, {
      ...base,
      refresh: true,
      live: offline,
    });
    expect(failed).toMatchObject({ source: "live", data: { elo: 2100 } });
    expect(await cachedProvider(live, { ...base, live: offline })).toEqual(
      previous,
    );
    expect(offline).toHaveBeenCalledTimes(1);
  });

  it("purges expired cache rows in bounded scheduled batches", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 502)
       INSERT INTO integration_cache (provider, resource, source, payload, fetched_at, expires_at)
       SELECT 'steam', 'player:' || i, 'sandbox', '{}', ?1, CASE WHEN i = 502 THEN ?2 ELSE ?1 END FROM n`,
    )
      .bind(new Date(0).toISOString(), new Date().toISOString())
      .run();
    const count = env.DB.prepare(
      "SELECT COUNT(*) AS count FROM integration_cache",
    );
    const event = createScheduledController({ cron: "13 * * * *" });
    await worker.scheduled(event, env);
    expect(await count.first<number>("count")).toBe(2);
    await worker.scheduled(event, env);
    expect(await count.first<number>("count")).toBe(1);
    expect(
      await env.DB.prepare(
        "SELECT resource FROM integration_cache",
      ).first<string>("resource"),
    ).toBe("player:502");
  });
});
