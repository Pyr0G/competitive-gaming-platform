import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Game } from "../shared/contracts";
import { rosterPositions, type IssuedInvitation } from "../shared/roster";
import {
  activeSessionSql,
  csrfGuard,
  fail,
  newId,
  readJson,
  requireAuth,
  sha256,
  throttle,
  type AppEnv,
} from "./core";
import { idSchema, parse } from "./moderation-shared";

const locked =
  "EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)";
const approved = `teams.status = 'approved' AND NOT EXISTS (
  SELECT 1 FROM current_team_moderation WHERE team_id = teams.id AND status = 'suspended'
)`;
const captain = `EXISTS (SELECT 1 ${activeSessionSql} AND users.id = teams.captain_id)`;
const canManage = `${approved} AND NOT ${locked} AND ${captain}`;
const timestamp = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export const rosterRouter = new Hono<AppEnv>();

async function rosterActor(c: Context<AppEnv>) {
  const actor = c.get("account").id;
  await throttle(c, `roster:${actor}`, 30, 60);
  return {
    teamId: parse(idSchema, c.req.param("id")),
    actor,
    token: c.get("session").token_hash,
  };
}

async function rejectChange(
  c: Context<AppEnv>,
  teamId: string,
  issuing = false,
) {
  const state = await c.env.DB.prepare(
    `SELECT ${locked} AS locked,
       teams.captain_id = team_members.user_id AND starter_places + substitute_places = 0 AS full
     FROM teams JOIN team_capacity ON team_capacity.team_id = teams.id
     JOIN team_members ON team_members.team_id = teams.id
     WHERE teams.id = ? AND team_members.user_id = ? AND EXISTS (SELECT 1 ${activeSessionSql})`,
  )
    .bind(
      teamId,
      c.get("account").id,
      c.get("account").id,
      c.get("session").token_hash,
    )
    .first<{ locked: number; full: number }>();
  if (state?.locked) fail(409, "ROSTER_LOCKED");
  if (issuing && state?.full) fail(409, "TEAM_FULL");
  fail(409, "CONFLICT");
}

rosterRouter.post(
  "/teams/:id/invitations",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { teamId, actor, token } = await rosterActor(c);
    const { expectedId } = await readJson(
      c,
      z.strictObject({ expectedId: idSchema.nullable() }),
    );
    const code = newId();
    const id = newId();
    const result = await c.env.DB.prepare(
      `INSERT INTO team_invitations (team_id, id, code_hash)
     SELECT teams.id, ?, ? FROM teams JOIN team_capacity ON team_capacity.team_id = teams.id
     WHERE teams.id = ? AND teams.game IS NOT NULL AND starter_places + substitute_places > 0
       AND (SELECT id FROM team_invitations WHERE team_id = teams.id AND used_at IS NULL
            AND expires_at > ${timestamp}) IS ?
       AND ${canManage}
     ON CONFLICT(team_id) DO UPDATE SET id = excluded.id, code_hash = excluded.code_hash,
       expires_at = excluded.expires_at, used_at = NULL
     RETURNING expires_at AS expiresAt`,
    )
      .bind(id, await sha256(code), teamId, expectedId, actor, token)
      .first<{ expiresAt: string }>();
    if (!result) return rejectChange(c, teamId, true);
    const invitation: IssuedInvitation = {
      id,
      code,
      expiresAt: result.expiresAt,
    };
    return c.json({ invitation }, 201);
  },
);

rosterRouter.delete(
  "/teams/:id/invitations/:invitationId",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { teamId, actor, token } = await rosterActor(c);
    const id = parse(idSchema, c.req.param("invitationId"));
    const result = await c.env.DB.prepare(
      `DELETE FROM team_invitations WHERE id = ? AND used_at IS NULL
     AND team_id IN (SELECT id FROM teams WHERE id = ? AND ${captain})`,
    )
      .bind(id, teamId, actor, token)
      .run();
    if (!result.meta.changes) fail(409, "CONFLICT");
    return c.json({ ok: true });
  },
);

const eligibility = `SELECT teams.id, teams.name, teams.tag, teams.game,
    CASE WHEN starter_places > 0 THEN 'starter' ELSE 'substitute' END AS position,
    CASE
      WHEN EXISTS (SELECT 1 FROM team_members WHERE user_id = ?1 AND team_id = teams.id)
        THEN 'TEAM_ALREADY_MEMBER'
      WHEN invite.used_at IS NOT NULL THEN 'INVITATION_REVOKED'
      WHEN invite.expires_at <= ${timestamp} THEN 'INVITATION_EXPIRED'
      WHEN ${locked} THEN 'ROSTER_LOCKED'
      WHEN starter_places + substitute_places = 0 THEN 'TEAM_FULL'
      WHEN EXISTS (SELECT 1 FROM team_members JOIN teams other ON other.id = team_members.team_id
                   WHERE user_id = ?1 AND other.game = teams.game)
        THEN 'TEAM_MEMBERSHIP_LIMIT'
    END AS error
  FROM team_invitations invite JOIN teams ON teams.id = invite.team_id
  JOIN team_capacity ON team_capacity.team_id = teams.id
  JOIN unbanned_users owner ON owner.id = teams.captain_id
  WHERE invite.code_hash = ?2 AND teams.game IS NOT NULL AND ${approved}
    AND EXISTS (SELECT 1 ${activeSessionSql})`;

async function invitationArgs(c: Context<AppEnv>) {
  const actor = c.get("account").id;
  await throttle(c, `team-invites:${actor}`, 30, 60);
  const { code } = await readJson(
    c,
    z.strictObject({ code: z.string().trim().uuid() }),
  );
  return [actor, await sha256(code), actor, c.get("session").token_hash];
}

rosterRouter.post(
  "/team-invitations/preview",
  requireAuth,
  csrfGuard,
  async (c) => {
    const row = await c.env.DB.prepare(eligibility)
      .bind(...(await invitationArgs(c)))
      .first<{
        id: string;
        name: string;
        tag: string;
        game: Game;
        error: string | null;
      }>();
    if (!row || row.error) fail(409, row?.error ?? "INVITATION_REVOKED");
    const { id, name, tag, game } = row;
    return c.json({ team: { id, name, tag, game } });
  },
);

rosterRouter.post(
  "/team-invitations/join",
  requireAuth,
  csrfGuard,
  async (c) => {
    const args = await invitationArgs(c);
    const db = c.env.DB;
    const [joined, , denied] = await db.batch<{
      teamId: string;
      error: string;
    }>([
      db
        .prepare(
          `INSERT INTO team_members(team_id, user_id, role, position)
       SELECT id, ?1, 'member', position FROM (${eligibility}) WHERE error IS NULL
       RETURNING team_id AS teamId`,
        )
        .bind(...args),
      db
        .prepare(
          `UPDATE team_invitations SET used_at = ${timestamp} WHERE code_hash = ? AND changes() = 1`,
        )
        .bind(args[1]),
      db
        .prepare(`SELECT error FROM (${eligibility}) WHERE changes() = 0`)
        .bind(...args),
    ]);
    if (!joined.results.length)
      fail(409, denied.results[0]?.error ?? "INVITATION_REVOKED");
    return c.json({ teamId: joined.results[0].teamId });
  },
);

rosterRouter.patch(
  "/teams/:id/recruitment",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { teamId, actor, token } = await rosterActor(c);
    const { recruiting } = await readJson(
      c,
      z.strictObject({ recruiting: z.boolean() }),
    );
    const result = await c.env.DB.prepare(
      `UPDATE teams SET recruiting = ?1 WHERE id = ?2 AND (?1 = 0 OR game IS NOT NULL)
     AND ${canManage}`,
    )
      .bind(Number(recruiting), teamId, actor, token)
      .run();
    if (!result.meta.changes) return rejectChange(c, teamId);
    return c.json({ ok: true });
  },
);

const joinedAt = z.string().datetime();
const memberSchema = z.strictObject({ memberId: idSchema, joinedAt });
const positionSchema = memberSchema
  .extend({
    position: z.enum(rosterPositions),
    swapWith: idSchema.optional(),
    swapJoinedAt: joinedAt.optional(),
  })
  .refine(
    (body) =>
      (body.swapWith === undefined) === (body.swapJoinedAt === undefined),
  );

rosterRouter.post("/teams/:id/position", requireAuth, csrfGuard, async (c) => {
  const { teamId, actor, token } = await rosterActor(c);
  const move = await readJson(c, positionSchema);
  const result = await c.env.DB.prepare(
    `WITH eligible AS MATERIALIZED (
       SELECT teams.id FROM teams
       JOIN team_capacity ON team_capacity.team_id = teams.id
       JOIN team_members member ON member.team_id = teams.id
       JOIN unbanned_users player ON player.id = member.user_id
       WHERE teams.id = ?1 AND member.user_id = ?2 AND member.joined_at = ?3 AND member.position <> ?4
         AND ((?5 IS NULL AND CASE ?4 WHEN 'starter' THEN starter_space ELSE substitute_space END > 0)
              OR EXISTS (SELECT 1 FROM team_members peer JOIN unbanned_users other ON other.id = peer.user_id
                         WHERE peer.team_id = teams.id AND peer.user_id = ?5 AND peer.joined_at = ?6 AND peer.position = ?4))
         AND ${canManage}
     )
     UPDATE team_members SET position = CASE position WHEN 'starter' THEN 'substitute' ELSE 'starter' END
     WHERE team_id IN (SELECT id FROM eligible) AND user_id IN (?2, ?5)`,
  )
    .bind(
      teamId,
      move.memberId,
      move.joinedAt,
      move.position,
      move.swapWith ?? null,
      move.swapJoinedAt ?? null,
      actor,
      token,
    )
    .run();
  if (!result.meta.changes) return rejectChange(c, teamId);
  return c.json({ ok: true });
});

rosterRouter.post("/teams/:id/remove", requireAuth, csrfGuard, async (c) => {
  const { teamId, actor, token } = await rosterActor(c);
  const member = await readJson(c, memberSchema);
  const result = await c.env.DB.prepare(
    `DELETE FROM team_members WHERE user_id = ? AND joined_at = ? AND role = 'member'
     AND team_id IN (SELECT id FROM teams WHERE id = ? AND ${canManage})`,
  )
    .bind(member.memberId, member.joinedAt, teamId, actor, token)
    .run();
  if (!result.meta.changes) return rejectChange(c, teamId);
  return c.json({ ok: true });
});

rosterRouter.post("/teams/:id/leave", requireAuth, csrfGuard, async (c) => {
  const { teamId, actor, token } = await rosterActor(c);
  const membership = await readJson(c, z.strictObject({ joinedAt }));
  const result = await c.env.DB.prepare(
    `DELETE FROM team_members WHERE user_id = ? AND joined_at = ? AND role = 'member'
     AND team_id IN (SELECT id FROM teams WHERE id = ? AND NOT ${locked})
     AND EXISTS (SELECT 1 ${activeSessionSql})`,
  )
    .bind(actor, membership.joinedAt, teamId, actor, token)
    .run();
  if (!result.meta.changes) return rejectChange(c, teamId);
  return c.json({ ok: true });
});
