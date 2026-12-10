import { describe, expect, it } from "vitest";
import {
  bracketSize,
  buildBracket,
  buildRoundRobin,
  decide,
  matchId,
  seedOrder,
  seedTeams,
} from "../src/features/competition/bracket";
import { matchScore, rankByScore } from "../src/features/competition/lfg";
import {
  findTournamentSchedule,
  mapResults,
  resolveMatch,
  showcaseMatches,
} from "../src/features/competition/matches";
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
});

describe("live bracket", () => {
  const bracket = buildBracket(tournament("winter-cup"));

  it("has the expected shape for eight teams", () => {
    expect(bracket.size).toBe(8);
    expect(bracket.rounds.map((round) => round.length)).toEqual([4, 2, 1]);
  });

  it("uses the published opening draw", () => {
    const [first] = bracket.rounds[0];
    expect(first.a.teamId).toBe("crimson-wolves");
    expect(first.b.teamId).toBe("nova-strike");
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

  it.each([2, 3, 4, 5, 6, 7, 8])(
    "schedules each pairing once without double-booking a team in a round of %i entrants",
    (count) => {
      const participants = Array.from({ length: count }, (_, i) => `team-${i}`);
      const { matches } = buildRoundRobin({
        ...tournament("sunday-micro"),
        participants,
      });
      const pairs = new Set(
        matches.map(({ a, b }) => [a.teamId, b.teamId].sort().join()),
      );
      expect(matches).toHaveLength((count * (count - 1)) / 2);
      expect(pairs.size).toBe(matches.length);
      const roundCount = count % 2 === 0 ? count - 1 : count;
      for (let round = 0; round < roundCount; round++) {
        const games = matches.filter((match) => match.round === round);
        expect(games).toHaveLength(Math.floor(count / 2));
        const teams = games.flatMap(({ a, b }) => [a.teamId, b.teamId]);
        expect(new Set(teams).size).toBe(teams.length);
        expect(
          teams.every((id) => id !== null && participants.includes(id)),
        ).toBe(true);
        expect(games.map((match) => match.id)).toEqual(
          games.map((_, i) => matchId("sunday-micro", round, i)),
        );
      }
    },
  );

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
  it("resolves exact fixture identifiers", () => {
    expect(resolveMatch("winter-cup~r3~m1")).toMatchObject({
      label: "final",
      bestOf: 3,
    });
    expect(resolveMatch("winter-cup~r1~m1")?.label).toBe("quarter");
    expect(resolveMatch("winter-cup~r9~m9")).toBeNull();
    expect(resolveMatch("winter-cup~r01~m1")).toBeNull();
    expect(resolveMatch("unknown")).toBeNull();
  });

  it("publishes the same scheduled series in the feed, tournament and scoreboard", () => {
    const expectedIds: string[] = [];
    for (const tournament of showcaseTournaments) {
      const schedule = findTournamentSchedule(tournament.id)!;
      expect(Boolean(schedule.robin)).toBe(tournament.format === "roundRobin");
      expect(Boolean(schedule.bracket)).toBe(
        tournament.format === "singleElimination",
      );
      for (const match of schedule.matches) {
        const view = resolveMatch(match.id)!;
        expect(view).toMatchObject({
          tournamentId: tournament.id,
          teamA: match.a.teamId,
          teamB: match.b.teamId,
          scoreA: match.a.score,
          scoreB: match.b.score,
          state: match.state,
          bestOf: tournament.bestOf,
        });
        if (match.bye || !match.a.teamId || !match.b.teamId) continue;
        if (match.state === "finished") {
          expect(mapResults(view).at(-1)?.winner).toBe(
            view.winner === view.teamA ? "a" : "b",
          );
        }
        expectedIds.push(match.id);
        const feed = showcaseMatches.find(({ id }) => id === match.id);
        expect(feed).toMatchObject({
          status: match.state,
          teamA: match.a.teamId,
          teamB: match.b.teamId,
          scoreA: match.a.score,
          scoreB: match.b.score,
        });
      }
    }
    expect(showcaseMatches.map(({ id }) => id)).toEqual(expectedIds);
  });

  it.each([
    ["m1", "nova-strike", "crimson-wolves"],
    ["m2", "iron-vanguard", "black-mamba"],
    ["m3", "polar-echo", "neon-havoc"],
    ["m4", "silent-forge", "orbital-kings"],
    ["m5", "apex-rift", "pixel-reapers"],
    ["m6", "dust-runners", "gamma-ray"],
    ["m7", "nova-strike", "iron-vanguard"],
    ["sunday-micro~r2~m3", "polar-echo", "pixel-reapers"],
    ["sunday-micro~r2~m4", "neon-havoc", "apex-rift"],
    ["sunday-micro~r3~m5", "neon-havoc", "pixel-reapers"],
    ["sunday-micro~r3~m6", "apex-rift", "pixel-reapers"],
  ])(
    "keeps the original opponents behind the legacy %s link",
    (id, teamA, teamB) => {
      const match = resolveMatch(id)!;
      expect([match.teamA, match.teamB].sort()).toEqual([teamA, teamB].sort());
      expect(resolveMatch(match.id)).toBe(match);
    },
  );

  it("splits a finished series into maps that add up", () => {
    const match = resolveMatch("winter-cup~r1~m1")!;
    const maps = mapResults(match);
    expect(maps).toHaveLength(match.scoreA! + match.scoreB!);
    expect(maps.filter((map) => map.winner === "a")).toHaveLength(
      match.scoreA!,
    );
    for (const map of maps) expect(Math.max(map.scoreA, map.scoreB)).toBe(13);
    expect(mapResults(resolveMatch("winter-cup~r3~m1")!)).toEqual([]);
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
