import { Hono } from "hono";
import { z } from "zod";
import type { TeamHandoverOffer } from "../shared/contracts";
import {
  activeSessionSql,
  csrfGuard,
  fail,
  newId,
  readJson,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import { idSchema, parse } from "./moderation-shared";

export const teamHandoverRouter = new Hono<AppEnv>();

teamHandoverRouter.post(
  "/teams/:id/handover",
  requireAuth,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const actorId = c.get("account").id;
    await throttle(c, `team-handover:${actorId}`, 30, 60);
    const { nomineeId } = await readJson(
      c,
      z.object({ nomineeId: z.uuid() }).strict(),
    );
    const result = await c.env.DB.prepare(
      `INSERT INTO team_handover_offers(team_id, nominee_id, offered_by, offer_id)
     SELECT teams.id, nominee.id, ?1, ?2 FROM teams
     JOIN team_members ON team_members.team_id = teams.id AND team_members.role = 'member'
     JOIN users nominee ON nominee.id = team_members.user_id AND nominee.banned_at IS NULL AND nominee.deleted_at IS NULL
     WHERE teams.id = ?3 AND nominee.id = ?4
       AND EXISTS (SELECT 1 ${activeSessionSql}
         AND (teams.captain_id = users.id OR (teams.captain_id IS NULL AND users.is_admin = 1)))
     ON CONFLICT(team_id) DO UPDATE SET nominee_id = excluded.nominee_id,
       offered_by = excluded.offered_by, offer_id = excluded.offer_id`,
    )
      .bind(
        actorId,
        newId(),
        teamId,
        nomineeId,
        actorId,
        c.get("session").token_hash,
      )
      .run();
    if (!result.meta.changes) fail(409, "CONFLICT");
    return c.json({ ok: true });
  },
);

teamHandoverRouter.get("/me/team-handovers", requireAuth, async (c) => {
  const userId = c.get("account").id;
  await throttle(c, `team-handovers:${userId}`, 60, 60);
  const { results } = await c.env.DB.prepare(
    `SELECT offers.offer_id AS id, teams.id AS teamId, teams.name AS teamName FROM team_handover_offers offers
     JOIN teams ON teams.id = offers.team_id
     JOIN users actor ON actor.id = offers.offered_by AND actor.banned_at IS NULL AND actor.deleted_at IS NULL
     WHERE offers.nominee_id = ? AND (teams.captain_id = actor.id OR (teams.captain_id IS NULL AND actor.is_admin = 1))
     ORDER BY offers.team_id LIMIT 20`,
  )
    .bind(userId)
    .all<TeamHandoverOffer>();
  return c.json({ offers: results });
});

teamHandoverRouter.post(
  "/me/team-handovers/:id/:decision",
  requireAuth,
  csrfGuard,
  async (c) => {
    const offerId = parse(idSchema, c.req.param("id"));
    const decision = parse(
      z.enum(["accept", "decline"]),
      c.req.param("decision"),
    );
    const userId = c.get("account").id;
    await throttle(c, `team-handover:${userId}`, 30, 60);
    const sql =
      decision === "decline"
        ? `DELETE FROM team_handover_offers WHERE nominee_id = ?1 AND offer_id = ?2`
        : `UPDATE teams SET captain_id = ?1 WHERE id IN (
       SELECT offers.team_id FROM team_handover_offers offers
       JOIN users actor ON actor.id = offers.offered_by AND actor.banned_at IS NULL AND actor.deleted_at IS NULL
       JOIN team_members ON team_members.team_id = offers.team_id AND team_members.user_id = ?1 AND team_members.role = 'member'
       WHERE offers.nominee_id = ?1 AND offers.offer_id = ?2
         AND (teams.captain_id = actor.id OR (teams.captain_id IS NULL AND actor.is_admin = 1))
     )`;
    const result = await c.env.DB.prepare(
      `${sql} AND EXISTS (SELECT 1 ${activeSessionSql})`,
    )
      .bind(userId, offerId, userId, c.get("session").token_hash)
      .run();
    if (!result.meta.changes) fail(409, "CONFLICT");
    return c.json({ ok: true });
  },
);
