import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useShowcaseMatchVisibility } from "../preview/store";
import { findShowcaseTeam } from "../showcase/teams";
import type { MatchState } from "./bracket";

export interface MatchCardData {
  id: string;
  teamA: string | null;
  teamB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winner: string | null;
  state: MatchState;
  bye?: boolean;
}

function TeamRow({
  teamId,
  score,
  won,
  lost,
  focus,
  follow,
}: {
  teamId: string | null;
  score: number | null;
  won: boolean;
  lost: boolean;
  focus: string | null;
  follow?: (teamId: string | null) => void;
}) {
  const { t } = useLocale();
  const team = teamId ? findShowcaseTeam(teamId) : undefined;
  const className = [
    "match-team",
    won ? "is-winner" : "",
    lost ? "is-loser" : "",
    focus && focus === teamId ? "is-followed" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={className}
      onMouseEnter={() => follow?.(teamId)}
      onMouseLeave={() => follow?.(null)}
    >
      {team ? (
        <>
          <TeamCrest name={team.name} tag={team.tag} size={24} />
          <span className="match-team-name">{team.name}</span>
        </>
      ) : (
        <span className="match-team-name is-tbd">{t("cmp.tbd")}</span>
      )}
      <b className="match-team-score">{score ?? "–"}</b>
    </div>
  );
}

export function MatchCard({
  match,
  focus = null,
  follow,
}: {
  match: MatchCardData;
  focus?: string | null;
  follow?: (teamId: string | null) => void;
}) {
  const { t } = useLocale();
  const isVisible = useShowcaseMatchVisibility();
  if (!isVisible(match.teamA, match.teamB)) return null;
  const known = Boolean(match.teamA && match.teamB) && !match.bye;
  const dimmed =
    focus !== null && focus !== match.teamA && focus !== match.teamB;
  const className = `match-card state-${match.state}${dimmed ? " is-dim" : ""}`;
  const body = (
    <>
      <header className="match-card-head">
        {match.bye ? (
          <span className="match-bye">{t("cmp.bye")}</span>
        ) : match.state === "pending" ? (
          <span className="match-bye">{t("cmp.pending")}</span>
        ) : (
          <StatusBadge
            status={
              match.state === "live"
                ? "live"
                : match.state === "finished"
                  ? "finished"
                  : "upcoming"
            }
          />
        )}
      </header>
      <TeamRow
        teamId={match.teamA}
        score={match.scoreA}
        won={match.winner !== null && match.winner === match.teamA}
        lost={match.winner !== null && match.winner !== match.teamA}
        focus={focus}
        follow={follow}
      />
      <TeamRow
        teamId={match.teamB}
        score={match.scoreB}
        won={match.winner !== null && match.winner === match.teamB}
        lost={match.winner !== null && match.winner !== match.teamB}
        focus={focus}
        follow={follow}
      />
    </>
  );
  return known ? (
    <Link
      to={`/matches/${match.id}`}
      className={className}
      aria-label={t("cmp.openMatch")}
    >
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
