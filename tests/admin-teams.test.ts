import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import type { TeamsResponse } from "../shared/contracts";
import type { ModeratedTeamsResponse } from "../shared/moderation";
import { register, request } from "./client";

it("counts the same teams as the active and pending administrator queues", async () => {
  const admin = await register("QueueModerator");
  const actor = admin.account.id;
  const team = env.DB.prepare(
    "INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, status) VALUES (?1, ?2, lower(?2), ?3, lower(?3), ?4, ?5)",
  );
  const restrict = env.DB.prepare(
    "INSERT INTO team_moderation (team_id, status, reason, updated_by) SELECT id, ?1, 'Synthetic restriction', ?2 FROM teams WHERE tag = ?3",
  );
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(actor),
    team.bind(crypto.randomUUID(), "Ready", "RDY", actor, "approved"),
    team.bind(crypto.randomUUID(), "Under review", "REV", actor, "approved"),
    team.bind(crypto.randomUUID(), "Suspended", "SUS", actor, "approved"),
    team.bind(crypto.randomUUID(), "Submission", "SUB", actor, "pending"),
    team.bind(crypto.randomUUID(), "Vacant", "VAC", null, "pending"),
    team.bind(crypto.randomUUID(), "Rejected", "REJ", actor, "rejected"),
    restrict.bind("review", actor, "REV"),
    restrict.bind("suspended", actor, "SUS"),
  ]);
  const get = (path: string) => request(path, "GET", undefined, admin);
  const pending = await (
    await get("/admin/teams/pending")
  ).json<TeamsResponse>();
  const active = await (
    await get("/admin/teams?status=active")
  ).json<ModeratedTeamsResponse>();
  expect(pending.teams.map((item) => item.tag)).toEqual(["SUB"]);
  expect(active.teams.map((item) => item.tag)).toEqual(["RDY"]);
  expect(await (await get("/admin/overview")).json()).toMatchObject({
    pendingTeams: pending.teams.length,
    activeTeams: active.teams.length,
    restrictedTeams: 2,
  });
  const all = await (await get("/admin/teams")).json<ModeratedTeamsResponse>();
  expect(all.teams).toHaveLength(6);
});
