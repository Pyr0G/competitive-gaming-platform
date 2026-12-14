import { Hono } from "hono";
import type { AppEnv } from "./core";

export const gameAccountsRouter = new Hono<AppEnv>();
