import { Hono } from "hono";
import { z } from "zod";
import {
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
  logDeletedTeam,
  logTeamAction,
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
      const [result] = await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE teams SET
             name = COALESCE(?1, name), name_key = COALESCE(?2, name_key),
             tag = COALESCE(?3, tag), tag_key = COALESCE(?4, tag_key)
           WHERE id = ?5`,
        ).bind(
          body.name ?? null,
          body.name?.toLowerCase() ?? null,
          body.tag ?? null,
          body.tag?.toLowerCase() ?? null,
          teamId,
        ),
        logTeamAction(c, teamId, "edit", body.reason, timestamp),
      ]);
      if (!result.meta.changes) fail(404, "NOT_FOUND");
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
    const team = await c.env.DB.prepare("SELECT name FROM teams WHERE id = ?1")
      .bind(teamId)
      .first<{ name: string }>();
    if (!team) fail(404, "NOT_FOUND");
    const [result] = await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM teams WHERE id = ?1").bind(teamId),
      logDeletedTeam(c, teamId, team.name, reason, now()),
    ]);
    if (!result.meta.changes) fail(404, "NOT_FOUND");
    return c.json({});
  },
);
