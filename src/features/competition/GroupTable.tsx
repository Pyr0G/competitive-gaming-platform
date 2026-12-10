import { Link } from "react-router-dom";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useModerationMap } from "../preview/store";
import { findShowcaseTeam } from "../showcase/teams";
import type { RoundRobin } from "./bracket";
import { MatchCard } from "./MatchCard";

export function GroupTable({ robin }: { robin: RoundRobin }) {
  const { t } = useLocale();
  const moderation = useModerationMap();
  const standings = robin.standings.filter(
    (row) => !moderation[row.teamId]?.deleted,
  );
  return (
    <div className="group-stage">
      <section className="panel">
        <div className="table-scroll">
          <table className="rank-table">
            <thead>
              <tr>
                <th>{t("rankings.place")}</th>
                <th>{t("rankings.team")}</th>
                <th>{t("rankings.played")}</th>
                <th>{t("rankings.won")}</th>
                <th>{t("rankings.lost")}</th>
                <th>{t("cmp.maps")}</th>
                <th>{t("cmp.points")}</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((row, index) => {
                const team = findShowcaseTeam(row.teamId);
                if (!team) return null;
                return (
                  <tr key={row.teamId} className={index === 0 ? "is-top" : ""}>
                    <td>
                      <span className={`rank-place place-${index + 1}`}>
                        {index + 1}
                      </span>
                    </td>
                    <td>
                      <Link to={`/teams/${team.id}`} className="rank-team">
                        <TeamCrest name={team.name} tag={team.tag} size={30} />
                        <strong>{team.name}</strong>
                      </Link>
                    </td>
                    <td>{row.played}</td>
                    <td>{row.won}</td>
                    <td>{row.lost}</td>
                    <td>
                      {row.mapsFor}:{row.mapsAgainst}
                    </td>
                    <td>
                      <b>{row.points}</b>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <div className="card-grid cgp-stagger">
        {robin.matches.map((match) => (
          <MatchCard
            key={match.id}
            match={{
              id: match.id,
              teamA: match.a.teamId,
              teamB: match.b.teamId,
              scoreA: match.a.score,
              scoreB: match.b.score,
              winner: match.winner,
              state: match.state,
            }}
          />
        ))}
      </div>
    </div>
  );
}
