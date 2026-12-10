import { describe, expect, it } from "vitest";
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
import { register, request, type Client } from "./client";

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
    expect((await request("/admin/overview", "GET", undefined, player)).status).toBe(403);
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
  it("lists visible teams for signed-in viewers", async () => {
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
    expect((await request(path)).status).toBe(401);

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
    expect(((await visible.json()) as PlayerTeamsResponse).teams).toHaveLength(1);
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
    const first = await cachedProvider(live, options);
    const second = await cachedProvider(live, options);
    expect(first).toMatchObject({ source: "live", data: { elo: 1500 } });
    expect(second.data).toEqual(first.data);
    expect(calls).toBe(1);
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
    await cachedProvider(live, {
      ...base,
      live: async () => ({ elo: 2100, nickname: "gamma" }),
    });
    const failed = await cachedProvider(live, {
      ...base,
      refresh: true,
      live: async () => {
        throw new Error("offline");
      },
    });
    expect(failed).toMatchObject({ source: "live", data: { elo: 2100 } });
  });

  it("purges long-expired cache rows", async () => {
    await env.DB.prepare(
      "INSERT INTO integration_cache (provider, resource, source, payload, fetched_at, expires_at) VALUES ('steam', 'old', 'sandbox', '{}', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')",
    ).run();
    await purgeIntegrationCache(env.DB);
    const left = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM integration_cache",
    ).first<number>("count");
    expect(left).toBe(0);
  });
});
