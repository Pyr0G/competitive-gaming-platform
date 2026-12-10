import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  postCovers,
  postTags,
  type AdminPostsResponse,
  type Post,
  type PostResponse,
  type PostsResponse,
} from "../shared/contracts";
import { postBannerUrl } from "../shared/post-banner";
import {
  ADMIN_PAGE_SIZE,
  activeSessionSql,
  adminActorSql,
  adminCursor,
  adminPage,
  assertCurrentAdmin,
  csrfGuard,
  fail,
  newId,
  now,
  readJson,
  requestKey,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";

interface PostRow {
  id: string;
  title: string;
  body: string;
  tag: Post["tag"];
  cover: Post["cover"];
  banner_url: string | null;
  author_username: string;
  created_at: string;
  updated_at: string;
}

const bannerUrlSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === "") return null;
    const url = postBannerUrl(value);
    if (url) return url;
    ctx.addIssue({ code: "custom", message: "Invalid banner URL" });
    return z.NEVER;
  });

const postSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(4000),
    tag: z.enum(postTags).optional(),
    cover: z.enum(postCovers).optional(),
    bannerUrl: bannerUrlSchema.optional(),
  })
  .strict();

export const postsRouter = new Hono<AppEnv>();

function toPost(row: PostRow): Post {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    tag: row.tag,
    cover: row.cover,
    bannerUrl: postBannerUrl(row.banner_url) ?? null,
    authorUsername: row.author_username,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const listSql = `SELECT posts.id, posts.title, posts.body, posts.tag, posts.cover, posts.banner_url, author.username AS author_username, posts.created_at, posts.updated_at
  FROM posts JOIN retained_player_names author ON author.id = posts.author_id`;
const postOrderSql = "ORDER BY posts.created_at DESC, posts.id DESC";
const postReturningSql = `id, title, body, tag, cover, banner_url, (SELECT username FROM retained_player_names WHERE id = posts.author_id) AS author_username, created_at, updated_at`;

function throttlePublicPosts(c: Context<AppEnv>) {
  return throttle(c, `posts:${c.get("account")?.id ?? requestKey(c)}`, 60, 60);
}

postsRouter.get("/posts", async (c) => {
  await throttlePublicPosts(c);
  const result = await c.env.DB.prepare(
    `${listSql} ${postOrderSql} LIMIT 4`,
  ).all<PostRow>();
  const response: PostsResponse = { posts: result.results.map(toPost) };
  return c.json(response);
});

postsRouter.get("/posts/:id", async (c) => {
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  await throttlePublicPosts(c);
  const row = await c.env.DB.prepare(`${listSql} WHERE posts.id = ?`)
    .bind(parsed.data)
    .first<PostRow>();
  if (!row) fail(404, "NOT_FOUND");
  const response: PostResponse = { post: toPost(row) };
  return c.json(response);
});

postsRouter.get("/admin/posts", requireAuth, requireAdmin, async (c) => {
  const after = adminCursor(c.req.query("cursor"));
  await throttle(c, `admin:posts:${c.get("account").id}`, 60, 60);
  const query = c.env.DB.prepare(
    `${listSql} ${after ? "WHERE (posts.created_at, posts.id) < (?, ?)" : ""}
     ${postOrderSql} LIMIT ${ADMIN_PAGE_SIZE + 1}`,
  );
  const result = await (
    after ? query.bind(after.createdAt, after.id) : query
  ).all<PostRow>();
  const page = adminPage(result.results);
  const response: AdminPostsResponse = {
    posts: page.rows.map(toPost),
    nextCursor: page.nextCursor,
  };
  return c.json(response);
});

postsRouter.post(
  "/admin/posts",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `admin:posts:write:${account.id}`, 20, 3600);
    const body = await readJson(c, postSchema);
    const id = newId();
    const created = now();
    const row = await c.env.DB.prepare(
      `INSERT INTO posts (id, author_id, title, body, tag, cover, banner_url, created_at, updated_at)
       SELECT ?, users.id, ?, ?, ?, ?, ?, ?, ? ${activeSessionSql} AND users.is_admin = 1
       RETURNING ${postReturningSql}`,
    )
      .bind(
        id,
        body.title,
        body.body,
        body.tag ?? "update",
        body.cover ?? "hex",
        body.bannerUrl ?? null,
        created,
        created,
        account.id,
        c.get("session").token_hash,
      )
      .first<PostRow>();
    if (!row) {
      await assertCurrentAdmin(c);
      fail(403, "FORBIDDEN");
    }
    return c.json({ post: toPost(row) }, 201);
  },
);

postsRouter.patch(
  "/admin/posts/:id",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `admin:posts:write:${account.id}`, 20, 3600);
    const parsed = z.uuid().safeParse(c.req.param("id"));
    if (!parsed.success) fail(404, "NOT_FOUND");
    const body = await readJson(c, postSchema);
    const updated = now();
    const row = await c.env.DB.prepare(
      `UPDATE posts SET title = ?, body = ?, tag = COALESCE(?, tag), cover = COALESCE(?, cover),
       banner_url = CASE WHEN ? THEN ? ELSE banner_url END, updated_at = ?
       WHERE id = ? AND EXISTS (${adminActorSql}) RETURNING ${postReturningSql}`,
    )
      .bind(
        body.title,
        body.body,
        body.tag ?? null,
        body.cover ?? null,
        body.bannerUrl === undefined ? 0 : 1,
        body.bannerUrl ?? null,
        updated,
        parsed.data,
        account.id,
        c.get("session").token_hash,
      )
      .first<PostRow>();
    if (!row) {
      await assertCurrentAdmin(c);
      fail(404, "NOT_FOUND");
    }
    return c.json({ post: toPost(row) });
  },
);

postsRouter.delete(
  "/admin/posts/:id",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const account = c.get("account");
    await throttle(c, `admin:posts:write:${account.id}`, 20, 3600);
    const parsed = z.uuid().safeParse(c.req.param("id"));
    if (!parsed.success) fail(404, "NOT_FOUND");
    const result = await c.env.DB.prepare(
      `DELETE FROM posts WHERE id = ? AND EXISTS (${adminActorSql})`,
    )
      .bind(parsed.data, account.id, c.get("session").token_hash)
      .run();
    if (result.meta.changes !== 1) {
      await assertCurrentAdmin(c);
      fail(404, "NOT_FOUND");
    }
    return c.json({});
  },
);
