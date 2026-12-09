import { useState } from "react";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { findShowcaseTeam } from "../showcase/teams";
import type { Bracket } from "./bracket";
import { roundLabelKey } from "./bracket";
import { MatchCard } from "./MatchCard";

export function BracketView({ bracket }: { bracket: Bracket }) {
  const { t } = useLocale();
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const focus = hovered ?? pinned;
  const teams = bracket.rounds[0]
    .flatMap((match) => [match.a.teamId, match.b.teamId])
    .filter((teamId) => teamId !== null)
    .map((teamId) => findShowcaseTeam(teamId))
    .filter((team) => team !== undefined);
  const total = bracket.rounds.length;
  return (
    <div className="bracket-wrap">
      <div className="bracket-follow" role="group" aria-label={t("cmp.follow")}>
        <span className="muted">{t("cmp.follow")}</span>
        {teams.map((team) => (
          <button
            key={team.id}
            className={`chip${pinned === team.id ? " is-active" : ""}`}
            aria-pressed={pinned === team.id}
            onClick={() => setPinned(pinned === team.id ? null : team.id)}
          >
            <TeamCrest name={team.name} tag={team.tag} size={18} />
            {team.tag}
          </button>
        ))}
      </div>
      <div className="bracket-scroll">
        <div
          className="bracket"
          role="group"
          aria-label={t("cmp.bracket")}
          style={{ ["--bracket-rows" as string]: bracket.rounds[0].length }}
        >
          {bracket.rounds.map((round, roundIndex) => (
            <section className="bracket-round" key={roundIndex}>
              <h3>
                {t(`cmp.round.${roundLabelKey(roundIndex, total)}`, {
                  number: roundIndex + 1,
                })}
              </h3>
              <div className="bracket-matches">
                {round.map((match) => (
                  <div
                    className={`bracket-slot${roundIndex > 0 ? " has-feeder" : ""}${
                      roundIndex < total - 1
                        ? match.index % 2 === 0
                          ? " joins-down"
                          : " joins-up"
                        : ""
                    }`}
                    key={match.id}
                  >
                    <MatchCard
                      match={{
                        id: match.id,
                        teamA: match.a.teamId,
                        teamB: match.b.teamId,
                        scoreA: match.a.score,
                        scoreB: match.b.score,
                        winner: match.winner,
                        state: match.state,
                        bye: match.bye,
                      }}
                      focus={focus}
                      follow={setHovered}
                    />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
