import { MatchPage } from "../competition/MatchPage";
import { TournamentDetailPage } from "../competition/TournamentDetailPage";
import type { ExtensionRoute } from "./types";

export const competitionRoutes: ExtensionRoute[] = [
  { path: "/tournaments/:id", element: <TournamentDetailPage /> },
  { path: "/matches/:id", element: <MatchPage /> },
];
