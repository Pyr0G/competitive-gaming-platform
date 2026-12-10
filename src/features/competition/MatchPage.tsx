import { Link, useParams } from "react-router-dom";
import { StatusBadge } from "../../components/art/StatusBadge";
import { RankBadge } from "../../components/art/RankBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useShowcaseMatchVisibility } from "../preview/store";
import {
  findShowcaseTeam,
  findShowcaseTournament,
  useFormat,
  type ShowcaseTeam,
} from "../showcase";
import { mapResults, resolveMatch, type MatchView } from "./matches";

function Side({
  team,
  score,
  winner,
}: {
  team: ShowcaseTeam | undefined;
  score: number | null;
  winner: boolean;
}) {
  const { t } = useLocale();
  return (
    <div className={`scoreboard-side${winner ? " is-winner" : ""}`}>
      {team ? (
        <Link to={`/teams/${team.id}`} className="scoreboard-team">
          <TeamCrest name={team.name} tag={team.tag} size={88} />
          <strong>{team.name}</strong>
        </Link>
      ) : (
        <div className="scoreboard-team">
          <strong className="is-tbd">{t("cmp.tbd")}</strong>
        </div>
      )}
      <b className="scoreboard-score">{score ?? "–"}</b>
    </div>
  );
}

function Roster({ team }: { team: ShowcaseTeam | undefined }) {
  if (!team) return null;
  return (
    <section className="panel">
      <h2 className="section-title">{team.name}</h2>
      <ul className="match-roster">
        {team.roster.map((player) => (
          <li key={player.handle}>
            <RankBadge tier={player.tier} size={32} />
            <strong>{player.handle}</strong>
            <small>{player.role}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function statusOf(match: MatchView) {
  return match.state === "pending" ? "upcoming" : match.state;
}

export function MatchPage() {
  const { id = "" } = useParams();
  const { t } = useLocale();
  const format = useFormat();
  const isVisible = useShowcaseMatchVisibility();
  const match = resolveMatch(id);
  if (!match || !isVisible(match.teamA, match.teamB)) {
    return (
      <div className="page-container section-page">
        <section className="panel">
          <h1>{t("cmp.matchMissing")}</h1>
          <Link to="/tournaments" className="button button-secondary">
            {t("cmp.backToTournaments")}
          </Link>
        </section>
      </div>
    );
  }
  const teamA = match.teamA ? findShowcaseTeam(match.teamA) : undefined;
  const teamB = match.teamB ? findShowcaseTeam(match.teamB) : undefined;
  const tournament = findShowcaseTournament(match.tournamentId);
  const maps = mapResults(match);
  return (
    <div className="page-container section-page match-page">
      <header className="scoreboard">
        <div className="scoreboard-meta">
          <StatusBadge status={statusOf(match)} />
          {tournament && (
            <Link to={`/tournaments/${tournament.id}`}>{tournament.name}</Link>
          )}
          <span className="muted">
            {t(`cmp.stage.${match.label}`, { number: match.round + 1 })}
            {match.kind === "maps" &&
              ` · ${t("cmp.bestOf", { count: match.bestOf })}`}
          </span>
          <span className="muted">{format.when(match.startsAt)}</span>
        </div>
        <div className="scoreboard-main">
          <Side
            team={teamA}
            score={match.scoreA}
            winner={match.winner !== null && match.winner === match.teamA}
          />
          <span className="scoreboard-versus">{t("ticker.versus")}</span>
          <Side
            team={teamB}
            score={match.scoreB}
            winner={match.winner !== null && match.winner === match.teamB}
          />
        </div>
        {match.map && (
          <p className="muted scoreboard-map">
            {t("cmp.map")}: <b>{match.map}</b>
          </p>
        )}
      </header>
      {maps.length > 0 && (
        <section className="panel">
          <h2 className="section-title">{t("cmp.mapResults")}</h2>
          <ol className="map-list">
            {maps.map((map, index) => (
              <li key={index}>
                <span className="map-name">{map.map}</span>
                <b className={map.winner === "a" ? "is-winner" : ""}>
                  {map.scoreA}
                </b>
                <span>:</span>
                <b className={map.winner === "b" ? "is-winner" : ""}>
                  {map.scoreB}
                </b>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="roster-pair">
        <Roster team={teamA} />
        <Roster team={teamB} />
      </div>
    </div>
  );
}
