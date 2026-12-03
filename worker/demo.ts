import { Hono } from "hono";
import {
  csrfGuard,
  fail,
  newId,
  now,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";

const demoPassword = "DemoPass123!";

const demoPlayers = [
  {
    username: "DemoEntry",
    email: "demo.entry@example.com",
    role: "entry",
    level: 7,
    bio: "Demo rifler for classroom walkthroughs.",
  },
  {
    username: "DemoAWP",
    email: "demo.awp@example.com",
    role: "awp",
    level: 8,
    bio: "Demo AWPer used in local showcases.",
  },
  {
    username: "DemoIGL",
    email: "demo.igl@example.com",
    role: "igl",
    level: 9,
    bio: "Demo IGL for recruitment and team demos.",
  },
  {
    username: "DemoFlex",
    email: "demo.flex@example.com",
    role: "flex",
    level: 6,
    bio: "Flexible demo player for roster examples.",
  },
] as const;

const demoTeams = [
  { name: "Neon Vanguard", tag: "NVG", captain: demoPlayers[0] },
  { name: "Northline", tag: "NLINE", captain: demoPlayers[1] },
  { name: "Red Circuit", tag: "RDC", captain: demoPlayers[2] },
] as const;

const demoPosts = [
  {
    title: "Season cup brief",
    body: "Registration opens this weekend. Build a five-stack, check the guide veto flow, and keep bios updated before lock.",
  },
  {
    title: "Recruitment desk live",
    body: "Captains can draft listings from Recruitment. Use role and level filters during the class demo.",
  },
  {
    title: "Fair-play review window",
    body: "Admins can schedule a player review with a meeting time. The notice lands in private chat.",
  },
] as const;

const sessionSql = `FROM users JOIN sessions ON sessions.user_id = users.id
  WHERE users.id = ? AND sessions.token_hash = ? AND users.banned_at IS NULL
  AND sessions.expires_at > ?`;
const adminSql = `${sessionSql} AND users.is_admin = 1`;

export const demoRouter = new Hono<AppEnv>();

demoRouter.post(
  "/admin/demo-seed",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    if (c.env.LOCAL_DEV !== "true") fail(404, "NOT_FOUND");
    const admin = c.get("account");
    await throttle(c, `admin-demo:${admin.id}`, 5, 3600);
    let passwordHash: string;
    try {
      passwordHash =
        await c.env.PASSWORD_HASHER.getByName("passwords").hash(demoPassword);
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }

    const db = c.env.DB;
    const created = now();
    const session = [admin.id, c.get("session").token_hash, created] as const;
    const players = demoPlayers.map((player) => {
      const usernameKey = player.username.toLowerCase();
      const emailKey = player.email.toLowerCase();
      return db
        .prepare(
          `INSERT INTO users (
           id, username, username_key, email, email_key, password_hash, bio,
           language, locale, time_zone, game_role, game_level, availability,
           spoken_languages, created_at
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, 'en', 'en-GB', 'UTC', ?, ?, '[]', '["en"]', ?
         ${adminSql}
         AND NOT EXISTS (
           SELECT 1 FROM users AS existing WHERE existing.username_key = ? AND existing.email_key = ?
         )`,
        )
        .bind(
          newId(),
          player.username,
          usernameKey,
          player.email,
          emailKey,
          passwordHash,
          player.bio,
          player.role,
          player.level,
          created,
          ...session,
          usernameKey,
          emailKey,
        );
    });

    const teams = demoTeams.flatMap((team) => {
      const teamId = newId();
      const nameKey = team.name.toLowerCase();
      const tagKey = team.tag.toLowerCase();
      return [
        db
          .prepare(
            `INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, created_at)
           SELECT ?, ?, ?, ?, ?, (SELECT id FROM users WHERE username_key = ? AND email_key = ?), ?
           ${adminSql}
           AND NOT EXISTS (SELECT 1 FROM teams WHERE name_key = ? AND tag_key = ?)`,
          )
          .bind(
            teamId,
            team.name,
            nameKey,
            team.tag,
            tagKey,
            team.captain.username.toLowerCase(),
            team.captain.email.toLowerCase(),
            created,
            ...session,
            nameKey,
            tagKey,
          ),
        db
          .prepare(
            `INSERT INTO team_members (team_id, user_id, role, joined_at)
           SELECT id, captain_id, 'captain', ? FROM teams WHERE id = ? AND changes() > 0`,
          )
          .bind(created, teamId),
      ];
    });

    const posts = demoPosts.map((post) =>
      db
        .prepare(
          `INSERT INTO posts (id, author_id, title, body, created_at, updated_at)
         SELECT ?, users.id, ?, ?, ?, ? ${adminSql}
         AND NOT EXISTS (SELECT 1 FROM posts WHERE title = ? AND body = ?)`,
        )
        .bind(
          newId(),
          post.title,
          post.body,
          created,
          created,
          ...session,
          post.title,
          post.body,
        ),
    );

    try {
      const [authorization] = await db.batch<{ is_admin: number }>([
        db.prepare(`SELECT users.is_admin ${sessionSql}`).bind(...session),
        ...players,
        ...teams,
        ...posts,
      ]);
      const actor = authorization.results[0];
      if (!actor) fail(401, "UNAUTHENTICATED");
      if (actor.is_admin !== 1) fail(403, "FORBIDDEN");
    } catch (error) {
      if (
        error instanceof Error &&
        /UNIQUE constraint failed/.test(error.message)
      )
        fail(409, "CONFLICT");
      throw error;
    }

    return c.json({
      ok: true,
      demoPassword,
      players: demoPlayers.map((player) => player.username),
      teams: demoTeams.map((team) => team.tag),
      posts: demoPosts.length,
    });
  },
);
