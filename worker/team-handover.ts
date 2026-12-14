import { Hono } from "hono";
import { z } from "zod";
import type { TeamHandoverOffer, TeamHandoverPage } from "../shared/contracts";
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
import { idSchema, parse, reasonSchema } from "./moderation-shared";

const canManage = `EXISTS (SELECT 1 ${activeSessionSql}
  AND (teams.captain_id = users.id OR (teams.captain_id IS NULL AND users.is_admin = 1)))`;
const eligibleOffer = `(teams.captain_id = actor.id OR
  (teams.captain_id IS NULL AND actor.is_admin = 1 AND EXISTS (
    SELECT 1 FROM moderation_log log
    WHERE log.handover_offer_id = offers.offer_id AND log.team_id = offers.team_id
      AND log.actor_id = offers.offered_by AND log.nominee_id = offers.nominee_id
      AND NOT EXISTS (SELECT 1 FROM team_handover_outcomes WHERE offer_id = offers.offer_id)
  )))`;
const pageSize = 20;

async function closeOffer(
  db: D1Database,
  offerId: string,
  condition: string,
  bindings: string[],
  outcome: "declined" | "cancelled",
  actor: string,
) {
  const [removed] = await db.batch([
    db
      .prepare(
        `DELETE FROM team_handover_offers WHERE offer_id = ? AND ${condition}`,
      )
      .bind(offerId, ...bindings),
    db
      .prepare(
        `UPDATE team_handover_outcomes SET outcome = ?, decided_by = ?
      WHERE offer_id = ? AND changes() = 1 AND outcome = 'cancelled' AND decided_by IS NULL`,
      )
      .bind(outcome, actor, offerId),
  ]);
  if (!removed.meta.changes) fail(409, "CONFLICT");
}

export const teamHandoverRouter = new Hono<AppEnv>();

teamHandoverRouter.post(
  "/teams/:id/handover",
  requireAuth,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const actorId = c.get("account").id;
    await throttle(c, `team-handover:${actorId}`, 30, 60);
    const { nomineeId, reason, expectedOfferId } = await readJson(
      c,
      z
        .object({
          nomineeId: z.uuid(),
          reason: reasonSchema.optional(),
          expectedOfferId: z.uuid().nullable().optional(),
        })
        .strict(),
    );
    const offerId = newId();
    const db = c.env.DB;
    const [result] = await db.batch([
      db
        .prepare(
          `INSERT INTO team_handover_offers(team_id, nominee_id, offered_by, offer_id)
     SELECT teams.id, nominee.id, ?1, ?2 FROM teams
     JOIN team_members ON team_members.team_id = teams.id AND team_members.role = 'member'
     JOIN unbanned_users nominee ON nominee.id = team_members.user_id
     WHERE teams.id = ?3 AND nominee.id = ?4
       AND NOT EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)
       AND (teams.captain_id IS NOT NULL OR ?5 IS NOT NULL)
       AND (?6 = 0 OR (SELECT offer_id FROM team_handover_offers WHERE team_id = teams.id) IS ?7)
       AND ${canManage}
     ON CONFLICT(team_id) DO UPDATE SET nominee_id = excluded.nominee_id,
       offered_by = excluded.offered_by, offer_id = excluded.offer_id`,
        )
        .bind(
          actorId,
          offerId,
          teamId,
          nomineeId,
          reason ?? null,
          Number(expectedOfferId !== undefined),
          expectedOfferId ?? null,
          actorId,
          c.get("session").token_hash,
        ),
      db
        .prepare(
          `INSERT INTO moderation_log (actor_id, team_id, team_name, action, reason, handover_offer_id, nominee_id)
        SELECT offers.offered_by, teams.id, teams.name, 'handover', ?, offers.offer_id, offers.nominee_id
        FROM team_handover_offers offers JOIN teams ON teams.id = offers.team_id
        WHERE offers.offer_id = ? AND teams.captain_id IS NULL AND changes() > 0`,
        )
        .bind(reason ?? null, offerId),
    ]);
    if (!result.meta.changes) fail(409, "CONFLICT");
    return c.json({ ok: true, offer: { id: offerId, nomineeId } });
  },
);

teamHandoverRouter.delete(
  "/teams/:id/handover/:offerId",
  requireAuth,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const offerId = parse(idSchema, c.req.param("offerId"));
    const actor = c.get("account").id;
    await throttle(c, `team-handover:${actor}`, 30, 60);
    await closeOffer(
      c.env.DB,
      offerId,
      `team_id = ? AND EXISTS (SELECT 1 FROM teams WHERE teams.id = team_handover_offers.team_id AND ${canManage})`,
      [teamId, actor, c.get("session").token_hash],
      "cancelled",
      actor,
    );
    return c.json({ ok: true });
  },
);

teamHandoverRouter.get("/me/team-handovers", requireAuth, async (c) => {
  const userId = c.get("account").id;
  await throttle(c, `team-handovers:${userId}`, 60, 60);
  const cursor = parse(z.uuid().optional(), c.req.query("cursor"));
  const { results } = await c.env.DB.prepare(
    `SELECT offers.offer_id AS id, teams.id AS teamId, teams.game,
       CASE WHEN teams.status = 'approved' AND NOT EXISTS (
         SELECT 1 FROM current_team_moderation WHERE team_id = teams.id AND status = 'suspended'
       ) THEN teams.name END AS teamName
     FROM team_handover_offers offers
     JOIN teams ON teams.id = offers.team_id
     JOIN unbanned_users actor ON actor.id = offers.offered_by
     WHERE offers.nominee_id = ? AND offers.team_id > ? AND ${eligibleOffer}
       AND EXISTS (SELECT 1 ${activeSessionSql})
       AND NOT EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)
     ORDER BY offers.team_id LIMIT ${pageSize + 1}`,
  )
    .bind(userId, cursor ?? "", userId, c.get("session").token_hash)
    .all<TeamHandoverOffer>();
  const offers = results.slice(0, pageSize);
  return c.json({
    offers,
    nextCursor: results.length > pageSize ? offers[pageSize - 1].teamId : null,
  } satisfies TeamHandoverPage);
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
    const session = c.get("session").token_hash;
    const db = c.env.DB;
    if (decision === "decline") {
      await closeOffer(
        db,
        offerId,
        `nominee_id = ? AND EXISTS (SELECT 1 ${activeSessionSql})`,
        [userId, userId, session],
        "declined",
        userId,
      );
      return c.json({ ok: true });
    }
    const sql = `UPDATE teams SET captain_id = ?1 WHERE id IN (
       SELECT offers.team_id FROM team_handover_offers offers
       JOIN unbanned_users actor ON actor.id = offers.offered_by
       JOIN team_members ON team_members.team_id = offers.team_id AND team_members.user_id = ?1 AND team_members.role = 'member'
       WHERE offers.nominee_id = ?1 AND offers.offer_id = ?2
         AND ${eligibleOffer}
         AND NOT EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)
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
