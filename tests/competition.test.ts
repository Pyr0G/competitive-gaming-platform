import { describe, expect, it } from "vitest";
import {
  bestOf,
  bracketSize,
  buildBracket,
  buildRoundRobin,
  decide,
  isRoundRobin,
  matchId,
  parseMatchId,
  seedOrder,
  seedTeams,
  tournamentMatches,
} from "../src/features/competition/bracket";
import { matchScore, rankByScore } from "../src/features/competition/lfg";
import { mapResults, resolveMatch } from "../src/features/competition/matches";
import {
  movement,
  ratingSeries,
  sparklinePath,
} from "../src/features/competition/trend";
import { showcaseTournaments } from "../src/features/showcase/tournaments";

const tournament = (id: string) => {
  const found = showcaseTournaments.find((item) => item.id === id);
  if (!found) throw new Error(`Missing showcase tournament ${id}`);
  return found;
};

describe("bracket seeding", () => {
  it("pairs the strongest seed with the weakest", () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it("rounds the bracket up to a power of two", () => {
    expect([1, 2, 3, 4, 5, 8, 9, 16].map(bracketSize)).toEqual([
      2, 2, 4, 4, 8, 8, 16, 16,
    ]);
  });

  it("orders teams by rating", () => {
    const seeded = seedTeams(tournament("winter-cup").participants);
    expect(seeded[0]).toBe("nova-strike");
    expect(seeded.at(-1)).toBe("gamma-ray");
  });

  it("parses formats", () => {
    expect(bestOf("Double elimination · BO3")).toBe(3);
    expect(bestOf("Swiss stage + playoffs")).toBe(1);
    expect(isRoundRobin("Round robin · BO1")).toBe(true);
    expect(isRoundRobin("Single elimination · BO1")).toBe(false);
  });

  it("builds and parses match identifiers", () => {
    expect(matchId("winter-cup", 1, 0)).toBe("winter-cup~r2~m1");
    expect(parseMatchId("winter-cup~r2~m1")).toEqual({
      tournamentId: "winter-cup",
      round: 1,
      index: 0,
    });
    expect(parseMatchId("not a match")).toBeNull();
  });
});

describe("live bracket", () => {
  const bracket = buildBracket(tournament("winter-cup"));

  it("has the expected shape for eight teams", () => {
    expect(bracket.size).toBe(8);
    expect(bracket.rounds.map((round) => round.length)).toEqual([4, 2, 1]);
  });

  it("starts with seed one against seed eight", () => {
    const [first] = bracket.rounds[0];
    expect(first.a.teamId).toBe("nova-strike");
    expect(first.b.teamId).toBe("gamma-ray");
  });

  it("finishes the first round and advances the winners", () => {
    for (const match of bracket.rounds[0]) {
      expect(match.state).toBe("finished");
      expect(match.winner).not.toBeNull();
    }
    const advanced = bracket.rounds[1].flatMap((match) => [
      match.a.teamId,
      match.b.teamId,
    ]);
    const winners = bracket.rounds[0].map((match) => match.winner);
    expect(advanced).toEqual(winners);
  });

  it("plays one semifinal live and keeps the final pending", () => {
    expect(bracket.rounds[1][0].state).toBe("live");
    expect(bracket.rounds[1][1].state).toBe("upcoming");
    expect(bracket.rounds[2][0].state).toBe("pending");
  });

  it("is deterministic", () => {
    expect(buildBracket(tournament("winter-cup"))).toEqual(bracket);
  });

  it("scores finished matches as a best of three", () => {
    for (const match of bracket.rounds[0]) {
      const scores = [match.a.score, match.b.score].sort();
      expect(scores[1]).toBe(2);
      expect(scores[0]).toBeLessThan(2);
    }
  });
});

describe("provisional brackets", () => {
  it("gives the top seed a bye when the field is not full", () => {
    const bracket = buildBracket(tournament("valorant-showdown"));
    expect(bracket.size).toBe(4);
    const byes = bracket.rounds[0].filter((match) => match.bye);
    expect(byes).toHaveLength(1);
    expect(byes[0].winner).toBe(
      seedTeams(tournament("valorant-showdown").participants)[0],
    );
    expect(bracket.rounds[1][0].a.teamId).toBe(byes[0].winner);
    expect(bracket.rounds[1][0].state).toBe("pending");
  });

  it("does not invent results before an open tournament starts", () => {
    const matches = buildBracket(tournament("night-cup")).rounds.flat();
    expect(matches.some((match) => match.state === "live")).toBe(false);
    expect(matches.filter((match) => match.state === "finished")).toHaveLength(
      0,
    );
  });

  it("builds a single final for two teams", () => {
    const bracket = buildBracket(tournament("recruits-trophy"));
    expect(bracket.rounds).toHaveLength(1);
    expect(bracket.rounds[0][0].state).toBe("upcoming");
  });
});

describe("round robin", () => {
  const robin = buildRoundRobin(tournament("sunday-micro"));

  it("schedules every pair once", () => {
    expect(robin.matches).toHaveLength(6);
    const pairs = new Set(
      robin.matches.map((match) =>
        [match.a.teamId, match.b.teamId].sort().join(),
      ),
    );
    expect(pairs.size).toBe(6);
  });

  it("keeps one live match and one upcoming match", () => {
    const states = robin.matches.map((match) => match.state);
    expect(states.filter((state) => state === "finished")).toHaveLength(4);
    expect(states.filter((state) => state === "live")).toHaveLength(1);
    expect(states.filter((state) => state === "upcoming")).toHaveLength(1);
  });

  it("awards three points per win and sorts the table", () => {
    const wins = robin.standings.reduce((sum, row) => sum + row.won, 0);
    expect(wins).toBe(4);
    for (const row of robin.standings) expect(row.points).toBe(row.won * 3);
    const points = robin.standings.map((row) => row.points);
    expect(points).toEqual([...points].sort((a, b) => b - a));
  });

  it("is routed through the tournament match helper", () => {
    expect(tournamentMatches(tournament("sunday-micro"))).toHaveLength(6);
    expect(tournamentMatches(tournament("winter-cup"))).toHaveLength(7);
  });
});

describe("decisions", () => {
  it("is stable and favours the stronger team on average", () => {
    const first = decide("nova-strike", "gamma-ray", "salt", 3);
    expect(decide("nova-strike", "gamma-ray", "salt", 3)).toEqual(first);
    let strongWins = 0;
    for (let index = 0; index < 200; index++)
      if (
        decide("nova-strike", "gamma-ray", `s${index}`, 3).winner ===
        "nova-strike"
      )
        strongWins++;
    expect(strongWins).toBeGreaterThan(150);
  });

  it("plays a single map for best of one", () => {
    const result = decide("nova-strike", "gamma-ray", "x", 1);
    expect(result.scoreA + result.scoreB).toBe(1);
  });
});

describe("match pages", () => {
  it("resolves featured and bracket matches", () => {
    expect(resolveMatch("m1")).toMatchObject({
      kind: "rounds",
      state: "live",
      label: "featured",
    });
    expect(resolveMatch("winter-cup~r3~m1")).toMatchObject({
      kind: "maps",
      label: "final",
      bestOf: 3,
    });
    expect(resolveMatch("winter-cup~r1~m1")?.label).toBe("quarter");
    expect(resolveMatch("winter-cup~r9~m9")).toBeNull();
    expect(resolveMatch("unknown")).toBeNull();
  });

  it("splits a finished series into maps that add up", () => {
    const match = resolveMatch("winter-cup~r1~m1")!;
    const maps = mapResults(match);
    expect(maps).toHaveLength(match.scoreA! + match.scoreB!);
    expect(maps.filter((map) => map.winner === "a")).toHaveLength(
      match.scoreA!,
    );
    for (const map of maps) expect(Math.max(map.scoreA, map.scoreB)).toBe(13);
    expect(mapResults(resolveMatch("m1")!)).toEqual([]);
  });
});

describe("looking for group scoring", () => {
  const query = {
    game: "cs2",
    role: "IGL",
    tier: "diamond",
    kind: "any",
  } as const;

  it("scores exact matches highest and ignores other games", () => {
    const exact = matchScore(
      {
        game: "cs2",
        role: "IGL",
        kind: "team",
        tier: "diamond",
        postedHoursAgo: 2,
      },
      query,
    );
    const near = matchScore(
      {
        game: "cs2",
        role: "IGL",
        kind: "team",
        tier: "platinum",
        postedHoursAgo: 2,
      },
      query,
    );
    expect(exact).toBe(100);
    expect(near).toBeLessThan(exact);
    expect(
      matchScore({ game: "valorant", role: "IGL", kind: "team" }, query),
    ).toBe(0);
  });

  it("filters by kind and sorts best first", () => {
    const candidates = [
      { game: "cs2", role: "AWP", kind: "player", tier: "gold" },
      { game: "cs2", role: "IGL", kind: "team", tier: "diamond" },
      { game: "cs2", role: "IGL", kind: "player", tier: "platinum" },
    ] as const;
    const ranked = rankByScore([...candidates], query);
    expect(ranked[0].candidate.kind).toBe("team");
    const onlyPlayers = rankByScore([...candidates], {
      ...query,
      kind: "player",
    });
    expect(
      onlyPlayers.every((entry) => entry.candidate.kind === "player"),
    ).toBe(true);
  });
});

describe("rating trends", () => {
  it("ends on the current rating and is repeatable", () => {
    const series = ratingSeries("nova-strike", 2418);
    expect(series).toHaveLength(8);
    expect(series.at(-1)).toBe(2418);
    expect(ratingSeries("nova-strike", 2418)).toEqual(series);
  });

  it("keeps movement small and draws a path", () => {
    expect(Math.abs(movement("nova-strike"))).toBeLessThanOrEqual(2);
    const path = sparklinePath([1, 3, 2], 100, 20);
    expect(path).toBe("M0.0 20.0 L50.0 0.0 L100.0 10.0");
    expect(sparklinePath([1], 100, 20)).toBe("");
  });
});
