import { Hono } from "hono";
import type { AppEnv } from "./core";
import { checkinRoutes } from "./checkin";
import { matchDisputeRoutes } from "./match-disputes";
import { matchLobbyRoutes } from "./match-lobby";

export const checkinRouter = new Hono<AppEnv>();

checkinRouter.route("/", checkinRoutes);
checkinRouter.route("/", matchLobbyRoutes);
checkinRouter.route("/", matchDisputeRoutes);
