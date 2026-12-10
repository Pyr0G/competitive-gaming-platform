import { createLocalStore } from "../../lib/local-store";
import type { Game } from "../showcase";

export const teamGamesStore = createLocalStore<Record<string, Game>>(
  "cgp.teamGames",
  {},
);
