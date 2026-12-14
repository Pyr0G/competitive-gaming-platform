import { Hono } from "hono";
import { z } from "zod";
import {
  adminActorSql,
  assertCurrentAdmin,
  csrfGuard,
  fail,
  now,
  readJson,
  requireAdmin,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import {
  idSchema,
  nameSchema,
  parse,
  reasonSchema,
  tagSchema,
  uniqueConflict,
} from "./moderation-shared";

const editSchema = z
  .object({
    name: nameSchema.optional(),
    tag: tagSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.tag !== undefined);

const deleteSchema = z.object({ reason: reasonSchema }).strict();

export const teamManageRouter = new Hono<AppEnv>();

teamManageRouter.patch(
  "/admin/teams/:id",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const body = await readJson(c, editSchema);
    await throttle(c, `admin-write:${c.get("account").id}`, 30, 60);
    const timestamp = now();
    try {
      const [, result] = await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO moderation_log (actor_id, team_id, team_name, edited_tag, action, reason, created_at)
           SELECT ?, id, COALESCE(?, name), COALESCE(?, tag), 'edit', ?, ? FROM teams
           WHERE id = ? AND EXISTS (${adminActorSql})`,
        ).bind(
          c.get("account").id,
          body.name ?? null,
          body.tag ?? null,
          body.reason,
          timestamp,
          teamId,
          c.get("account").id,
          c.get("session").token_hash,
        ),
        c.env.DB.prepare(
          `UPDATE teams SET
             name = COALESCE(?1, name), name_key = COALESCE(?2, name_key),
             tag = COALESCE(?3, tag), tag_key = COALESCE(?4, tag_key)
           WHERE id = ?5 AND changes() = 1`,
        ).bind(
          body.name ?? null,
          body.name?.toLowerCase() ?? null,
          body.tag ?? null,
          body.tag?.toLowerCase() ?? null,
          teamId,
        ),
      ]);
      if (!result.meta.changes) {
        await assertCurrentAdmin(c);
        fail(404, "NOT_FOUND");
      }
    } catch (error) {
      if (uniqueConflict(error)) fail(409, "TEAM_UNAVAILABLE");
      throw error;
    }
    return c.json({});
  },
);

teamManageRouter.post(
  "/admin/teams/:id/delete",
  requireAuth,
  requireAdmin,
  csrfGuard,
  async (c) => {
    const teamId = parse(idSchema, c.req.param("id"));
    const { reason } = await readJson(c, deleteSchema);
    await throttle(c, `admin-write:${c.get("account").id}`, 30, 60);
    const actorId = c.get("account").id;
    const [, deleted] = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO moderation_log (actor_id, team_id, team_name, action, reason, created_at)
         SELECT ?, id, name, 'delete', ?, ? FROM teams
         WHERE id = ? AND EXISTS (${adminActorSql})
           AND NOT EXISTS (SELECT 1 FROM active_team_locks WHERE team_id = teams.id)`,
      ).bind(
        actorId,
        reason,
        now(),
        teamId,
        actorId,
        c.get("session").token_hash,
      ),
      c.env.DB.prepare("DELETE FROM teams WHERE id = ? AND changes() = 1").bind(
        teamId,
      ),
    ]);
    if (!deleted.meta.changes) {
      await assertCurrentAdmin(c);
      if (
        await c.env.DB.prepare(
          "SELECT 1 FROM active_team_locks WHERE team_id = ?",
        )
          .bind(teamId)
          .first()
      )
        fail(409, "ROSTER_LOCKED");
      fail(404, "NOT_FOUND");
    }
    return c.json({});
  },
);
