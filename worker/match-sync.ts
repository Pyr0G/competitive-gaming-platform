import { z } from "zod";
import { validSeriesScore } from "../shared/checkin";
import { fail, type Bindings } from "./core";
import { cachedProvider, providerJson } from "./integrations";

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

async function liveResult(faceitMatchId: string, key: string) {
  const match = faceitMatch.parse(
    await providerJson(
      `https://open.faceit.com/data/v4/matches/${encodeURIComponent(faceitMatchId)}`,
      { headers: { Authorization: `Bearer ${key}` } },
    ),
  );
  const status = match.status.toUpperCase();
  if (status === "FINISHED") {
    if (!match.results) throw new Error("Missing match scores");
    return {
      scoreA: match.results.score.faction1,
      scoreB: match.results.score.faction2,
      state: "finished" as const,
    };
  }
  return {
    scoreA: null,
    scoreB: null,
    state: ongoing.has(status) ? ("ongoing" as const) : ("scheduled" as const),
  };
}

export async function faceitMatchResult(
  env: Bindings,
  faceitMatchId: string,
  bestOf: number,
) {
  const result = await cachedProvider(env, {
    provider: "faceit",
    resource: `match:${faceitMatchId}:bo${bestOf}`,
    ttlSeconds: 120,
    schema: resultSchema.refine(({ state, scoreA, scoreB }) =>
      state === "finished"
        ? scoreA !== null &&
          scoreB !== null &&
          validSeriesScore(bestOf, scoreA, scoreB)
        : scoreA === null && scoreB === null,
    ),
    sandbox: () => ({
      scoreA: null,
      scoreB: null,
      state: "scheduled" as const,
    }),
    live: (key) => liveResult(faceitMatchId, key),
  });
  if (result.source !== "live") fail(503, "SERVICE_UNAVAILABLE");
  return result;
}
