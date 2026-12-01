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
  { name: "Neon Vanguard", tag: "NVG" },
  { name: "Northline", tag: "NLINE" },
  { name: "Red Circuit", tag: "RDC" },
] as const;

const demoPosts = [
  {
    title: "Season cup brief",
    body: "Registration opens this weekend. Build a five-stack, check the guide veto flow, and keep bios updated before lock.",
    bannerUrl:
      "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1200&q=80",
  },
  {
    title: "Recruitment desk live",
    body: "Captains can draft listings from Recruitment. Use role and level filters during the class demo.",
    bannerUrl: null,
  },
  {
    title: "Fair-play review window",
    body: "Admins can schedule a player review with a meeting time. The notice lands in private chat.",
    bannerUrl:
      "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80",
  },
] as const;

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
    const created = now();
    let passwordHash: string;
    try {
      passwordHash =
        await c.env.PASSWORD_HASHER.getByName("passwords").hash(demoPassword);
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }

    const playerIds: string[] = [];
    for (const player of demoPlayers) {
      const existing = await c.env.DB.prepare(
        "SELECT id FROM users WHERE username_key = ?",
      )
        .bind(player.username.toLowerCase())
        .first<{ id: string }>();
      if (existing) {
        playerIds.push(existing.id);
        continue;
      }
      const id = newId();
      await c.env.DB.prepare(
        `INSERT INTO users (
          id, username, username_key, email, email_key, password_hash, bio,
          language, locale, time_zone, game_role, game_level, availability,
          spoken_languages, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'en', 'en-GB', 'UTC', ?, ?, '[]', '["en"]', ?)`,
      )
        .bind(
          id,
          player.username,
          player.username.toLowerCase(),
          player.email,
          player.email.toLowerCase(),
          passwordHash,
          player.bio,
          player.role,
          player.level,
          created,
        )
        .run();
      playerIds.push(id);
    }

    for (const [index, team] of demoTeams.entries()) {
      const exists = await c.env.DB.prepare(
        "SELECT id FROM teams WHERE tag_key = ?",
      )
        .bind(team.tag.toLowerCase())
        .first();
      if (exists) continue;
      const captainId = playerIds[index % playerIds.length] ?? admin.id;
      const teamId = newId();
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO teams (id, name, name_key, tag, tag_key, captain_id, status, icon_url, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'approved', NULL, ?)`,
        ).bind(
          teamId,
          team.name,
          team.name.toLowerCase(),
          team.tag,
          team.tag.toLowerCase(),
          captainId,
          created,
        ),
        c.env.DB.prepare(
          `INSERT INTO team_members (team_id, user_id, role, joined_at)
           VALUES (?, ?, 'captain', ?)`,
        ).bind(teamId, captainId, created),
      ]);
    }

    for (const post of demoPosts) {
      const exists = await c.env.DB.prepare(
        "SELECT id FROM posts WHERE title = ? AND author_id = ?",
      )
        .bind(post.title, admin.id)
        .first();
      if (exists) continue;
      await c.env.DB.prepare(
        `INSERT INTO posts (id, author_id, title, body, banner_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          newId(),
          admin.id,
          post.title,
          post.body,
          post.bannerUrl,
          created,
          created,
        )
        .run();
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
