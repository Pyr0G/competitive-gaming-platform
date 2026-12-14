import { z } from "zod";
import { winsNeeded } from "../shared/checkin";
import type { Bindings } from "./core";
import {
  cachedProvider,
  providerJson,
  seededRandom,
  type ProviderResult,
} from "./integrations";

export interface MatchResult {
  scoreA: number | null;
  scoreB: number | null;
  state: "finished" | "ongoing" | "scheduled";
}

const resultSchema = z.object({
  scoreA: z.number().int().min(0).max(3).nullable(),
  scoreB: z.number().int().min(0).max(3).nullable(),
  state: z.enum(["finished", "ongoing", "scheduled"]),
});

const faceitMatch = z.object({
  status: z.string().max(32),
  results: z
    .object({
      score: z.object({
        faction1: z.number().int().min(0).max(3),
        faction2: z.number().int().min(0).max(3),
      }),
    })
    .nullish(),
});

const ongoing = new Set([
  "ONGOING",
  "READY",
  "VOTING",
  "CONFIGURING",
  "CHECK_IN",
]);

export function sandboxResult(faceitMatchId: string, bestOf: number) {
  const random = seededRandom(`match:${faceitMatchId}`);
  const needed = winsNeeded(bestOf);
  const loser = Math.floor(random() * needed);
  const winnerA = random() < 0.5;
  return {
    scoreA: winnerA ? needed : loser,
    scoreB: winnerA ? loser : needed,
    state: "finished" as const,
  };
}

async function liveResult(faceitMatchId: string, key: string) {
  const match = faceitMatch.parse(
    await providerJson(
      `https://open.faceit.com/data/v4/matches/${encodeURIComponent(faceitMatchId)}`,
      { headers: { Authorization: `Bearer ${key}` } },
    ),
  );
  const status = match.status.toUpperCase();
  if (status === "FINISHED" && match.results)
    return {
      scoreA: match.results.score.faction1,
      scoreB: match.results.score.faction2,
      state: "finished" as const,
    };
  return {
    scoreA: null,
    scoreB: null,
    state: ongoing.has(status) ? ("ongoing" as const) : ("scheduled" as const),
  };
}

export function faceitMatchResult(
  env: Bindings,
  faceitMatchId: string,
  bestOf: number,
  refresh = false,
): Promise<ProviderResult<MatchResult>> {
  return cachedProvider(env, {
    provider: "faceit",
    resource: `match:${faceitMatchId}:bo${bestOf}`,
    ttlSeconds: 120,
    schema: resultSchema,
    refresh,
    sandbox: () => sandboxResult(faceitMatchId, bestOf),
    live: (key) => liveResult(faceitMatchId, key),
  });
}
