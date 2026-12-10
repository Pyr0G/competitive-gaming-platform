import { Hono } from "hono";
import type { AppEnv } from "./core";
import { alertsRouter } from "./moderation-alerts";
import { auditRouter } from "./moderation-audit";
import { teamManageRouter } from "./moderation-manage";
import { teamListRouter } from "./moderation-teams";

export const moderationRouter = new Hono<AppEnv>();

moderationRouter.route("/", teamListRouter);
moderationRouter.route("/", teamManageRouter);
moderationRouter.route("/", alertsRouter);
moderationRouter.route("/", auditRouter);
