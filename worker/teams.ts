import { Hono } from "hono";
import { z } from "zod";
import { teamGames, type Game } from "../shared/contracts";
import type {
  TeamDetails,
  PendingTeamHandover,
  TeamMember,
  TeamSummary,
  TeamsResponse,
} from "../shared/contracts";
import { teamHandoverRouter } from "./team-handover";
import { openAlertsSql, statusRevisionSql } from "./moderation-shared";
import { validTeamIcon } from "../shared/team-icon";
import {
  activeSessionSql,
  adminActorSql,
  csrfGuard,
  decodeCursor,
  encodeCursor,
  fail,
  newId,
  parseSearchQuery,
  readJson,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";

interface TeamRow {
  id: string;
  name: string;
  tag: string;
  game: Game | null;
  status: "pending" | "approved" | "rejected";
  moderation_status: TeamSummary["moderationStatus"];
  suspended_until: string | null;
  icon_pixels: string | null;
  captain_id: string | null;
  frozen: number;
  captain_username: string | null;
  member_count: number;
  created_at: string;
}

interface MemberRow {
  id: string;
  username: string;
  role: "captain" | "member";
  joined_at: string;
}

const nameSchema = z
  .string()
  .trim()
  .max(64)
  .transform((value) => value.normalize("NFKC"))
  .refine(
    (value) =>
      [...value].length >= 3 &&
      [...value].length <= 32 &&
      /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'-]*$/u.test(value),
  );
const tagSchema = z
  .string()
  .trim()
  .max(16)
  .transform((value) => value.normalize("NFKC").toUpperCase())
  .refine((value) => /^[A-Z0-9]{2,5}$/.test(value));
const createSchema = z
  .object({
    name: nameSchema,
    tag: tagSchema,
    game: z.enum(teamGames).nullish(),
    iconPixels: z.string().refine(validTeamIcon).nullable().default(null),
  })
  .strict();
const reviewSchema = createSchema.extend({ captainId: z.uuid() });
const cursorSchema = z
  .object({ createdAt: z.string().datetime({ precision: 3 }), id: z.uuid() })
  .strict();

const teamSql = (
  includeBannedCaptain = false,
) => `SELECT teams.id, teams.name, teams.tag, teams.game, teams.status, teams.icon_pixels,
  COALESCE(team_moderation.status, 'active') AS moderation_status,
  team_moderation.suspended_until,
  teams.captain_id IS NULL AS frozen, captain.id AS captain_id, captain.username AS captain_username,
  (SELECT COUNT(*) FROM team_members JOIN unbanned_users AS roster_user ON roster_user.id = team_members.user_id
   WHERE team_members.team_id = teams.id) AS member_count, teams.created_at
  FROM teams LEFT JOIN ${includeBannedCaptain ? "users" : "unbanned_users"} AS captain ON captain.id = teams.captain_id
  LEFT JOIN current_team_moderation AS team_moderation ON team_moderation.team_id = teams.id`;

const publishedTeamSql =
  "teams.status = 'approved' AND COALESCE(team_moderation.status, 'active') <> 'suspended'";
export const canViewTeamSql = `(${publishedTeamSql} OR teams.captain_id = ? OR ? = 1)`;

export const teamsRouter = new Hono<AppEnv>();
teamsRouter.route("/", teamHandoverRouter);

function toTeam(row: TeamRow): TeamSummary {
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    game: row.game,
    status: row.status,
    moderationStatus: row.moderation_status,
    iconPixels: row.icon_pixels,
    captainId: row.captain_id,
    captainUsername: row.captain_username,
    memberCount: row.member_count,
    createdAt: row.created_at,
  };
}

function uniqueConflict(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/.test(error.message)
  );
}

export async function listTeams(
  db: D1Database,
  query: string,
  encodedCursor?: string,
  options?: { captainId?: string; pendingOnly?: boolean; game?: Game },
): Promise<TeamsResponse> {
  const cursor = decodeCursor(encodedCursor, cursorSchema);
  const conditions: string[] = [];
  const bindings: string[] = [];
  if (options?.pendingOnly) {
    conditions.push(
      "teams.status = 'pending' AND teams.captain_id IS NOT NULL",
    );
  } else if (options?.captainId) {
    conditions.push(`(${publishedTeamSql} OR teams.captain_id = ?)`);
    bindings.push(options.captainId);
  } else {
    conditions.push(publishedTeamSql);
  }
  if (options?.game) {
    conditions.push("teams.game = ?");
    bindings.push(options.game);
  }
  if (query) {
    conditions.push(
      "(instr(teams.name_key, ?) > 0 OR instr(teams.tag_key, ?) > 0)",
    );
    bindings.push(query, query);
  }
  if (cursor) {
    conditions.push("(teams.created_at, teams.id) < (?, ?)");
    bindings.push(cursor.createdAt, cursor.id);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const statement = db.prepare(
    `${teamSql(options?.pendingOnly)} ${where} ORDER BY teams.created_at DESC, teams.id DESC LIMIT 21`,
  );
  const result = await (
    bindings.length ? statement.bind(...bindings) : statement
  ).all<TeamRow>();
  const teams = result.results.slice(0, 20).map(toTeam);
  const last = teams.at(-1);
  return {
    teams,
    nextCursor:
      result.results.length > 20 && last
        ? encodeCursor({ createdAt: last.createdAt, id: last.id })
        : null,
  };
}

teamsRouter.get("/teams", async (c) => {
  const account = c.get("account");
  if (!account) fail(401, "UNAUTHENTICATED");
  await throttle(c, `teams:${account.id}`, 60, 60);
  const query = parseSearchQuery(c.req.query("q") ?? "", true);
  const game = z.enum(teamGames).optional().safeParse(c.req.query("game"));
  if (!game.success) fail(400, "INVALID_INPUT");
  return c.json(
    await listTeams(c.env.DB, query, c.req.query("cursor"), {
      captainId: account.id,
      game: game.data,
    }),
  );
});

teamsRouter.get("/teams/:id", async (c) => {
  const account = c.get("account");
  if (!account) fail(401, "UNAUTHENTICATED");
  await throttle(c, `teams:one:${account.id}`, 60, 60);
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const tokenHash = c.get("session").token_hash;
  const queries = [
    c.env.DB.prepare(
      `${teamSql()} WHERE teams.id = ? AND ${canViewTeamSql}`,
    ).bind(parsed.data, account.id, Number(account.isAdmin)),
    c.env.DB.prepare(
      `SELECT users.id, users.username, team_members.role, team_members.joined_at
       FROM team_members INNER JOIN unbanned_users AS users ON users.id = team_members.user_id
       WHERE team_members.team_id = ?
       ORDER BY CASE team_members.role WHEN 'captain' THEN 0 ELSE 1 END, users.username_key`,
    ).bind(parsed.data),
    c.env.DB.prepare(
      `SELECT offers.offer_id AS id, offers.nominee_id AS nomineeId FROM team_handover_offers offers
       JOIN teams ON teams.id = offers.team_id WHERE teams.id = ?
       AND EXISTS (SELECT 1 ${activeSessionSql} AND (teams.captain_id = users.id OR (teams.captain_id IS NULL AND users.is_admin = 1)))`,
    ).bind(parsed.data, account.id, tokenHash),
  ];
  if (account.isAdmin) {
    queries.push(
      c.env.DB.prepare(
        `SELECT ${statusRevisionSql} AS statusRevision, ${openAlertsSql} AS openAlerts
         FROM teams WHERE id = ? AND EXISTS (${adminActorSql})`,
      ).bind(parsed.data, account.id, tokenHash),
    );
  }
  const [teamResult, memberResult, offerResult, adminResult] =
    await c.env.DB.batch<
      | TeamRow
      | MemberRow
      | PendingTeamHandover
      | NonNullable<TeamDetails["adminModeration"]>
    >(queries);
  const team = teamResult.results[0] as TeamRow | undefined;
  if (!team) fail(404, "NOT_FOUND");
  const adminModeration = adminResult
    ?.results[0] as TeamDetails["adminModeration"];
  if (account.isAdmin && !adminModeration) fail(403, "FORBIDDEN");
  const response: { team: TeamDetails } = {
    team: {
      ...toTeam(team),
      frozen: Boolean(team.frozen),
      ...(team.moderation_status === "suspended"
        ? { suspendedUntil: team.suspended_until }
        : {}),
      ...(adminModeration ? { adminModeration } : {}),
      ...(offerResult.results.length
        ? { handoverOffer: offerResult.results[0] as PendingTeamHandover }
        : {}),
      members: (memberResult.results as MemberRow[]).map(
        (member): TeamMember => ({
          id: member.id,
          username: member.username,
          role: member.role,
          joinedAt: member.joined_at,
        }),
      ),
    },
  };
  return c.json(response);
});

teamsRouter.post("/teams", requireAuth, csrfGuard, async (c) => {
  const account = c.get("account");
  await throttle(c, `teams:create:${account.id}`, 10, 3600);
  const body = await readJson(c, createSchema);
  const id = newId();
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO teams (id, name, name_key, tag, tag_key, game, captain_id, status, icon_pixels)
         SELECT ?, ?, ?, ?, ?, ?, users.id, 'pending', ? ${activeSessionSql}`,
      ).bind(
        id,
        body.name,
        body.name.toLowerCase(),
        body.tag,
        body.tag.toLowerCase(),
        body.game ?? null,
        body.iconPixels,
        account.id,
        c.get("session").token_hash,
      ),
      c.env.DB.prepare(
        `INSERT INTO team_members (team_id, user_id, role)
         SELECT id, captain_id, 'captain' FROM teams WHERE id = ? AND changes() > 0`,
      ).bind(id),
    ]);
    if (results[0].meta.changes === 0) fail(401, "UNAUTHENTICATED");
    if (results[0].meta.changes !== 1 || results[1].meta.changes !== 1)
      fail(500, "INTERNAL_ERROR");
  } catch (error) {
    if (uniqueConflict(error)) fail(409, "TEAM_UNAVAILABLE");
    throw error;
  }
  const team = await c.env.DB.prepare(`${teamSql()} WHERE teams.id = ?`)
    .bind(id)
    .first<TeamRow>();
  if (!team) fail(500, "INTERNAL_ERROR");
  return c.json({ team: toTeam(team) }, 201);
});

teamsRouter.post("/teams/:id/resubmit", requireAuth, csrfGuard, async (c) => {
  const account = c.get("account");
  await throttle(c, `teams:create:${account.id}`, 10, 3600);
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const body = await readJson(c, createSchema);
  try {
    const result = await c.env.DB.prepare(
      `UPDATE teams SET name = ?, name_key = ?, tag = ?, tag_key = ?, game = COALESCE(?, game), icon_pixels = ?, status = 'pending'
       WHERE id = ? AND captain_id = ? AND status = 'rejected'
         AND EXISTS (SELECT 1 ${activeSessionSql})`,
    )
      .bind(
        body.name,
        body.name.toLowerCase(),
        body.tag,
        body.tag.toLowerCase(),
        body.game ?? null,
        body.iconPixels,
        parsed.data,
        account.id,
        account.id,
        c.get("session").token_hash,
      )
      .run();
    if (!result.meta.changes) fail(409, "CONFLICT");
  } catch (error) {
    if (uniqueConflict(error)) fail(409, "TEAM_UNAVAILABLE");
    throw error;
  }
  const team = await c.env.DB.prepare(`${teamSql()} WHERE teams.id = ?`)
    .bind(parsed.data)
    .first<TeamRow>();
  if (!team) fail(500, "INTERNAL_ERROR");
  return c.json({ team: toTeam(team) });
});

teamsRouter.get(
  "/admin/teams/pending",
  requireAuth,
  requireAdmin,
  async (c) => {
    await throttle(c, `admin-teams:${c.get("account").id}`, 60, 60);
    return c.json(
      await listTeams(c.env.DB, "", c.req.query("cursor"), {
        pendingOnly: true,
      }),
    );
  },
);

teamsRouter.post(
  "/admin/teams/:id/:decision",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `admin-teams-write:${account.id}`, 30, 60);
    const parsed = z.uuid().safeParse(c.req.param("id"));
    const decision = c.req.param("decision");
    if (!parsed.success || (decision !== "approve" && decision !== "reject"))
      fail(404, "NOT_FOUND");
    const reviewed = await readJson(c, reviewSchema);
    const db = c.env.DB;
    const [result] = await db.batch([
      db
        .prepare(
          `UPDATE teams SET status = ? WHERE id = ? AND status = 'pending' AND captain_id = ?
           AND name = ? AND tag = ? AND game IS ? AND icon_pixels IS ?
           AND EXISTS (SELECT 1 ${activeSessionSql} AND users.is_admin = 1)`,
        )
        .bind(
          decision === "approve" ? "approved" : "rejected",
          parsed.data,
          reviewed.captainId,
          reviewed.name,
          reviewed.tag,
          reviewed.game ?? null,
          reviewed.iconPixels,
          account.id,
          c.get("session").token_hash,
        ),
      db
        .prepare(
          `INSERT INTO admin_actions(actor_id, team_id, team_name, team_tag, action)
         SELECT ?, id, name, tag, ? FROM teams WHERE id = ? AND changes() = 1`,
        )
        .bind(
          account.id,
          decision === "approve" ? "approve_team" : "reject_team",
          parsed.data,
        ),
    ]);
    if (!result.meta.changes) fail(409, "CONFLICT");
    if (decision === "reject") return c.json({ ok: true });
    const team = await c.env.DB.prepare(`${teamSql()} WHERE teams.id = ?`)
      .bind(parsed.data)
      .first<TeamRow>();
    if (!team) fail(404, "NOT_FOUND");
    return c.json({ team: toTeam(team) });
  },
);
