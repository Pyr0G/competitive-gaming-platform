import { Hono } from "hono";
import type { AppEnv } from "./core";

export const moderationRouter = new Hono<AppEnv>();
