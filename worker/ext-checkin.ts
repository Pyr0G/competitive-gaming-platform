import { Hono } from "hono";
import type { AppEnv } from "./core";

export const checkinRouter = new Hono<AppEnv>();
