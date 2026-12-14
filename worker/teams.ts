import { Hono, type Context } from "hono";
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
import {
  starterLimit,
  substituteLimit,
  type TeamInvitation,
} from "../shared/roster";
import {
  nameSchema,
  tagSchema,
  uniqueConflict,
  openAlertsSql,
  statusRevisionSql,
} from "./moderation-shared";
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
  requestKey,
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
  settings_revision: number;
  captain_id: string | null;
  frozen: number;
  captain_username: string | null;
  member_count: number;
  recruiting: number;
  locked: number;
  starter_places: number;
  substitute_places: number;
  starter_space: number;
  substitute_space: number;
  created_at: string;
}

interface MemberRow {
  position: TeamMember["position"];
  id: string;
  username: string;
  role: "captain" | "member";
  joined_at: string;
}

const createSchema = z
  .object({
    name: nameSchema,
    tag: tagSchema,
    game: z.enum(teamGames).nullish(),
    iconPixels: z.string().refine(validTeamIcon).nullable().default(null),
  })
  .strict();
const reviewSchema = createSchema.extend({ captainId: z.uuid() });
const settingsSchema = createSchema.extend({
  expectedRevision: z.int().nonnegative(),
});
const cursorSchema = z
  .object({ createdAt: z.string().datetime({ precision: 3 }), id: z.uuid() })
  .strict();

const lockedSql =
  "EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)";
const teamSql = (
  includeBannedCaptain = false,
) => `SELECT teams.id, teams.name, teams.tag, teams.game, teams.status, teams.icon_pixels, teams.settings_revision,
  COALESCE(team_moderation.status, 'active') AS moderation_status,
  team_moderation.suspended_until,
  teams.recruiting, capacity.starter_places, capacity.substitute_places, capacity.starter_space, capacity.substitute_space,
  ${lockedSql} AS locked,
  teams.captain_id IS NULL AS frozen, captain.id AS captain_id, captain.username AS captain_username,
  (SELECT COUNT(*) FROM team_members JOIN unbanned_users AS roster_user ON roster_user.id = team_members.user_id
   WHERE team_members.team_id = teams.id) AS member_count, teams.created_at
  FROM teams JOIN team_capacity capacity ON capacity.team_id = teams.id
  LEFT JOIN ${includeBannedCaptain ? "users" : "unbanned_users"} AS captain ON captain.id = teams.captain_id
  LEFT JOIN current_team_moderation AS team_moderation ON team_moderation.team_id = teams.id`;

export const publishedTeamSql =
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
    recruiting:
      !!row.recruiting &&
      row.status === "approved" &&
      row.moderation_status !== "suspended" &&
      !!row.captain_id &&
      !row.locked &&
      row.starter_places + row.substitute_places > 0,
    locked: Boolean(row.locked),
    starterPlaces: row.starter_places,
    substitutePlaces: row.substitute_places,
    createdAt: row.created_at,
  };
}

export async function listTeams(
  db: D1Database,
  query: string,
  encodedCursor?: string,
  options?: {
    captainId?: string;
    pendingOnly?: boolean;
    game?: Game;
    recruiting?: boolean;
  },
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
  if (options?.recruiting) {
    conditions.push(`${publishedTeamSql} AND teams.recruiting = 1 AND captain.id IS NOT NULL
      AND capacity.starter_places + capacity.substitute_places > 0 AND NOT ${lockedSql}`);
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
  const recruiting = z
    .enum(["true", "false"])
    .optional()
    .safeParse(c.req.query("recruiting"));
  if (!game.success || !recruiting.success) fail(400, "INVALID_INPUT");
  return c.json(
    await listTeams(c.env.DB, query, c.req.query("cursor"), {
      captainId: account.id,
      game: game.data,
      recruiting: recruiting.data === "true",
    }),
  );
});

teamsRouter.get("/teams/:id", async (c) => {
  const account = c.get("account");
  await throttle(c, `teams:one:${account?.id ?? requestKey(c)}`, 60, 60);
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const tokenHash = c.get("session")?.token_hash;
  const queries = [
    c.env.DB.prepare(
      `${teamSql()} WHERE teams.id = ? AND (${publishedTeamSql}
       OR EXISTS (SELECT 1 ${activeSessionSql} AND (teams.captain_id = users.id OR users.is_admin = 1)))`,
    ).bind(parsed.data, account?.id ?? null, tokenHash ?? null),
    c.env.DB.prepare(
      `SELECT users.id, users.username, team_members.role, team_members.joined_at, team_members.position
       FROM team_members INNER JOIN unbanned_users AS users ON users.id = team_members.user_id
       WHERE team_members.team_id = ?
       ORDER BY CASE team_members.role WHEN 'captain' THEN 0 ELSE 1 END, team_members.position, users.username_key`,
    ).bind(parsed.data),
  ];
  if (account)
    queries.push(
      c.env.DB.prepare(
        `SELECT offers.offer_id AS id, offers.nominee_id AS nomineeId FROM team_handover_offers offers
       JOIN teams ON teams.id = offers.team_id WHERE teams.id = ?
       AND EXISTS (SELECT 1 ${activeSessionSql} AND (teams.captain_id = users.id OR (teams.captain_id IS NULL AND users.is_admin = 1)))`,
      ).bind(parsed.data, account.id, tokenHash),
      c.env.DB.prepare(
        `SELECT i.id, i.expires_at AS expiresAt FROM team_invitations i JOIN teams ON teams.id = i.team_id
       WHERE i.team_id = ? AND i.used_at IS NULL AND i.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
         AND EXISTS (SELECT 1 ${activeSessionSql} AND teams.captain_id = users.id)`,
      ).bind(parsed.data, account.id, tokenHash),
    );
  if (account?.isAdmin) {
    queries.push(
      c.env.DB.prepare(
        `SELECT ${statusRevisionSql} AS statusRevision, ${openAlertsSql} AS openAlerts
         FROM teams WHERE id = ? AND EXISTS (${adminActorSql})`,
      ).bind(parsed.data, account.id, tokenHash),
    );
  }
  const [teamResult, memberResult, offerResult, invitationResult, adminResult] =
    await c.env.DB.batch<
      | TeamRow
      | MemberRow
      | PendingTeamHandover
      | TeamInvitation
      | NonNullable<TeamDetails["adminModeration"]>
    >(queries);
  const team = teamResult.results[0] as TeamRow | undefined;
  if (!team) {
    const archive = await c.env.DB.prepare(
      "SELECT id, name, tag, game, created_at AS createdAt, closed_at AS archivedAt FROM team_archives WHERE id = ? AND published = 1",
    )
      .bind(parsed.data)
      .first<
        Pick<
          TeamDetails,
          "id" | "name" | "tag" | "game" | "createdAt" | "archivedAt"
        >
      >();
    if (!archive) fail(404, "NOT_FOUND");
    return c.json({
      team: {
        ...archive,
        status: "approved",
        moderationStatus: "active",
        captainId: null,
        captainUsername: null,
        iconPixels: null,
        memberCount: 0,
        members: [],
        starterPlaces: 0,
        substitutePlaces: 0,
        recruiting: false,
        recruitmentOpen: false,
        locked: false,
        frozen: false,
      } satisfies TeamDetails,
    });
  }
  const adminModeration = adminResult
    ?.results[0] as TeamDetails["adminModeration"];
  if (account?.isAdmin && !adminModeration) fail(403, "FORBIDDEN");
  const response: { team: TeamDetails } = {
    team: {
      ...toTeam(team),
      ...(account?.id === team.captain_id && {
        captainOptions: {
          settingsRevision: team.settings_revision,
          canChangeGame:
            team.game === null ||
            (team.status === "rejected" &&
              team.starter_space + team.substitute_space ===
                starterLimit + substituteLimit - 1),
          canMoveToStarter: team.starter_space > 0,
          canMoveToSubstitute: team.substitute_space > 0,
        },
      }),
      frozen: Boolean(team.frozen),
      recruitmentOpen: Boolean(team.recruiting),
      ...(team.moderation_status === "suspended"
        ? { suspendedUntil: team.suspended_until }
        : {}),
      ...(adminModeration ? { adminModeration } : {}),
      ...(invitationResult?.results.length
        ? { invitation: invitationResult.results[0] as TeamInvitation }
        : {}),
      ...(offerResult?.results.length
        ? { handoverOffer: offerResult.results[0] as PendingTeamHandover }
        : {}),
      members: (memberResult.results as MemberRow[]).map(
        (member): TeamMember => ({
          id: member.id,
          username: member.username,
          role: member.role,
          position: member.position,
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
         SELECT ?, ?, ?, ?, ?, ?, users.id, 'pending', ? ${activeSessionSql}
         AND NOT EXISTS (SELECT 1 FROM team_members m JOIN teams t ON t.id = m.team_id
           WHERE m.user_id = users.id AND t.game = ?6)`,
      ).bind(
        id,
        body.name,
        body.name.toLowerCase(),
        body.tag,
        body.tag.toLowerCase(),
        body.game ?? "cs2",
        body.iconPixels,
        account.id,
        c.get("session").token_hash,
      ),
      c.env.DB.prepare(
        `INSERT INTO team_members (team_id, user_id, role)
         SELECT id, captain_id, 'captain' FROM teams WHERE id = ? AND changes() > 0`,
      ).bind(id),
    ]);
    if (results[0].meta.changes === 0) {
      if (
        !(await c.env.DB.prepare(`SELECT 1 ${activeSessionSql}`)
          .bind(account.id, c.get("session").token_hash)
          .first())
      )
        fail(401, "UNAUTHENTICATED");
      fail(409, "TEAM_MEMBERSHIP_LIMIT");
    }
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

async function submitEdits(c: Context<AppEnv>, mode: "settings" | "resubmit") {
  const account = c.get("account");
  await throttle(c, `teams:create:${account.id}`, 10, 3600);
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const expected =
    mode === "settings" ? await readJson(c, settingsSchema) : null;
  const body = expected ?? (await readJson(c, createSchema));
  try {
    const result = await c.env.DB.prepare(
      `UPDATE teams SET name = ?, name_key = ?, tag = ?, tag_key = ?, game = COALESCE(?, game), icon_pixels = ?, status = 'pending'
       WHERE id = ? AND captain_id = ? AND status = ?
         AND (?10 IS NULL OR settings_revision = ?10)
         AND NOT ${lockedSql}
         AND (status = 'rejected' OR NOT EXISTS (SELECT 1 FROM current_team_moderation WHERE team_id = teams.id AND status = 'suspended'))
         AND (?5 IS NULL OR game = ?5 OR (
           (game IS NULL OR (status = 'rejected' AND NOT EXISTS (
              SELECT 1 FROM team_members WHERE team_id = teams.id AND user_id <> teams.captain_id
           )))
           AND NOT EXISTS (
             SELECT 1 FROM team_members members JOIN team_members other ON members.user_id = other.user_id
             JOIN teams existing ON existing.id = other.team_id
             WHERE members.team_id = teams.id AND existing.id <> teams.id AND existing.game = ?5
           )
         ))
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
        expected ? "approved" : "rejected",
        expected?.expectedRevision ?? null,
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
}

teamsRouter.post("/teams/:id/resubmit", requireAuth, csrfGuard, (c) =>
  submitEdits(c, "resubmit"),
);
teamsRouter.patch("/teams/:id/settings", requireAuth, csrfGuard, (c) =>
  submitEdits(c, "settings"),
);

teamsRouter.post("/teams/:id/close", requireAuth, csrfGuard, async (c) => {
  const account = c.get("account");
  await throttle(c, `teams:close:${account.id}`, 10, 3600);
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  const body = await readJson(
    c,
    z.object({ name: nameSchema, tag: tagSchema }).strict(),
  );
  const result = await c.env.DB.prepare(
    `DELETE FROM teams WHERE id = ? AND name = ? AND tag = ? AND captain_id = ?
       AND NOT ${lockedSql} AND EXISTS (SELECT 1 ${activeSessionSql})`,
  )
    .bind(
      parsed.data,
      body.name,
      body.tag,
      account.id,
      account.id,
      c.get("session").token_hash,
    )
    .run();
  if (!result.meta.changes) {
    if (
      await c.env.DB.prepare(
        `SELECT 1 FROM teams WHERE id = ? AND captain_id = ? AND ${lockedSql}`,
      )
        .bind(parsed.data, account.id)
        .first()
    )
      fail(409, "ROSTER_LOCKED");
    fail(409, "CONFLICT");
  }
  return c.json({ ok: true });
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
