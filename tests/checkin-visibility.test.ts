import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminDisputesResponse, LobbyResponse } from "../shared/checkin";
import { call, lobby, match, readyLobby, tournament } from "./checkin-fixtures";
import { register } from "./client";

const route = `/matches/${match}/lobby`;
const faceitMatchId = "1-synthetic-match";
const provider = { FACEIT_API_KEY: "synthetic" };

afterEach(() => vi.unstubAllGlobals());

describe("lobby visibility", () => {
  it("limits match evidence to its author and staff and keeps moderator notes private", async () => {
    const { staff, alpha, bravo } = await readyLobby({ faceitMatchId });
    const reportUrl = "https://example.com/captain.png";
    const proofUrl = "https://example.com/dispute.png";
    const reason = "Review the submitted evidence.";
    const note = "Synthetic private resolution.";
    const report = await lobby(
      await call(`${route}/report`, alpha.client, "POST", {
        scoreA: 2,
        scoreB: 1,
        proofUrl: reportUrl,
      }),
    );
    expect(report.reports[0].proofUrl).toBe(reportUrl);
    const created = await lobby(
      await call(`${route}/dispute`, alpha.client, "POST", {
        reason,
        proofUrl,
      }),
    );
    expect(created.dispute).toMatchObject({ reason, proofUrl });
    const opponent = await lobby(await call(route, bravo.client));
    expect(opponent.reports[0].proofUrl).toBeNull();
    expect(opponent.dispute).toBeNull();
    for (const viewer of [undefined, await register("Spectator")]) {
      const spectator = await lobby(await call(route, viewer));
      expect(spectator).toMatchObject({
        status: "disputed",
        reports: [],
        dispute: null,
        faceit: null,
      });
    }

    const resolved = await lobby(
      await call(
        `/admin/disputes/${created.dispute!.id}/resolve`,
        staff,
        "POST",
        {
          scoreA: 2,
          scoreB: 1,
          note,
        },
      ),
    );
    expect(resolved.dispute).toMatchObject({
      resolutionNote: note,
      proofUrl,
      reason,
    });
    expect(resolved.reports[0].proofUrl).toBe(reportUrl);
    const submitter = await lobby(await call(route, alpha.client));
    expect(submitter.dispute).toMatchObject({ proofUrl, resolutionNote: null });
    const guest = await lobby(await call(route));
    expect(guest).toMatchObject({
      status: "verified",
      winner: "a",
      dispute: null,
      reports: [],
    });
  });

  it("hides suspended and unpublished team data and drops captain access when play ends", async () => {
    const { staff, alpha, bravo } = await readyLobby({ faceitMatchId });
    await env.DB.prepare(
      "INSERT INTO team_moderation(team_id, status, reason, updated_by) VALUES (?, 'suspended', 'Synthetic', ?)",
    )
      .bind(alpha.team.id, staff.account.id)
      .run();
    expect((await lobby(await call(route))).teamA).toBeNull();
    expect((await lobby(await call(route, bravo.client))).teamA).toBeNull();
    expect((await lobby(await call(route, staff))).teamA?.id).toBe(
      alpha.team.id,
    );
    const hidden = await call(route, alpha.client);
    expect(await hidden.json()).toMatchObject({
      game: "cs2",
      format: "single_elimination",
      slots: 8,
      viewerSide: null,
      lobby: { faceit: null },
    });
    expect((await call(`${route}/sync`, alpha.client, "POST")).status).toBe(
      403,
    );
    await env.DB.prepare(
      "UPDATE team_moderation SET suspended_until = ? WHERE team_id = ?",
    )
      .bind(new Date(Date.now() - 60000).toISOString(), alpha.team.id)
      .run();
    expect((await lobby(await call(route))).teamA?.id).toBe(alpha.team.id);

    expect(
      (
        await call(
          `/admin/tournaments/${tournament}/checkin/end`,
          staff,
          "POST",
          { status: "cancelled" },
        )
      ).status,
    ).toBe(200);
    await env.DB.prepare("UPDATE teams SET status = 'pending' WHERE id = ?")
      .bind(alpha.team.id)
      .run();
    const closed = (await (
      await call(route, bravo.client)
    ).json()) as LobbyResponse;
    expect(closed).toMatchObject({
      eventStatus: "cancelled",
      viewerSide: null,
      lobby: { teamA: null, faceit: null },
    });
  });

  it("loads a full dispute page with its reports and continues after equal timestamps", async () => {
    const { staff, alpha, bravo } = await readyLobby();
    const ids = Array.from({ length: 26 }, () => crypto.randomUUID());
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO match_lobbies(match_id, tournament_id, team_a_id, team_b_id, best_of, status)
         SELECT value, ?, ?, ?, 3, 'disputed' FROM json_each(?)`,
      ).bind(tournament, alpha.team.id, bravo.team.id, JSON.stringify(ids)),
      env.DB.prepare(
        `INSERT INTO match_disputes(id, match_id, reason)
         SELECT value, value, 'Synthetic ' || value FROM json_each(?)`,
      ).bind(JSON.stringify(ids)),
      env.DB.prepare(
        `INSERT INTO match_reports(match_id, team_id, score_a, score_b, proof_screenshot_url)
         SELECT value, ?, 2, 1, 'https://example.com/' || value FROM json_each(?)`,
      ).bind(alpha.team.id, JSON.stringify(ids)),
    ]);
    const first = (await (
      await call("/admin/disputes", staff)
    ).json()) as AdminDisputesResponse;
    expect(first.disputes).toHaveLength(25);
    expect(first.nextCursor).toBeTruthy();
    const next = (await (
      await call(
        `/admin/disputes?cursor=${encodeURIComponent(first.nextCursor!)}`,
        staff,
      )
    ).json()) as AdminDisputesResponse;
    expect(next.disputes).toHaveLength(1);
    expect(next.nextCursor).toBeNull();
    const all = [...first.disputes, ...next.disputes];
    expect(all.map((item) => item.id)).toEqual(ids.sort().reverse());
    for (const item of all) {
      expect(item.lobby.matchId).toBe(item.id);
      expect(item.lobby.reports[0].proofUrl).toBe(
        `https://example.com/${item.id}`,
      );
    }
    expect((await call("/admin/disputes?cursor=invalid", staff)).status).toBe(
      400,
    );
    await env.DB.prepare(
      "UPDATE lineup_events SET status = 'cancelled' WHERE id = ?",
    )
      .bind(tournament)
      .run();
    expect(await (await call("/admin/disputes", staff)).json()).toEqual({
      disputes: [],
      nextCursor: null,
    });
  });
});

describe("FACEIT match comparisons", () => {
  it("fails closed on provider failure without persisting or returning a simulated score", async () => {
    const { alpha } = await readyLobby({ faceitMatchId });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    const failure = await call(
      `${route}/sync`,
      alpha.client,
      "POST",
      undefined,
      provider,
    );
    expect(failure.status).toBe(503);
    expect((await lobby(await call(route, alpha.client))).faceit).toMatchObject(
      {
        scoreA: null,
        scoreB: null,
        source: null,
        syncedAt: null,
      },
    );
  });

  it("honors the live cache across captain and administrator requests", async () => {
    const { staff, alpha } = await readyLobby({ faceitMatchId });
    const fetchMatch = vi.fn(async () =>
      Response.json({
        status: "FINISHED",
        results: { score: { faction1: 2, faction2: 1 } },
      }),
    );
    vi.stubGlobal("fetch", fetchMatch);
    for (const client of [alpha.client, staff]) {
      const result = await lobby(
        await call(`${route}/sync`, client, "POST", undefined, provider),
      );
      expect(result.faceit).toMatchObject({
        source: "live",
        scoreA: 2,
        scoreB: 1,
      });
    }
    expect(fetchMatch).toHaveBeenCalledTimes(1);
  });

  it("rechecks the active session before updating a lobby after a provider call", async () => {
    const { staff, alpha } = await readyLobby({ faceitMatchId });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?")
          .bind(alpha.client.account.id)
          .run();
        return Response.json({
          status: "FINISHED",
          results: { score: { faction1: 2, faction2: 1 } },
        });
      }),
    );
    const response = await call(
      `${route}/sync`,
      alpha.client,
      "POST",
      undefined,
      provider,
    );
    expect(response.status).toBe(409);
    expect((await lobby(await call(route, staff))).faceit).toMatchObject({
      syncedAt: null,
      source: null,
    });
  });
});
