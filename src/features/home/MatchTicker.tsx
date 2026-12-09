import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import {
  findShowcaseTeam,
  showcaseMatches,
  type ShowcaseMatch,
} from "../showcase";

function TickerMatch({ match }: { match: ShowcaseMatch }) {
  const { t } = useLocale();
  const teamA = findShowcaseTeam(match.teamA);
  const teamB = findShowcaseTeam(match.teamB);
  if (!teamA || !teamB) return null;
  const upcoming = match.status === "upcoming";
  return (
    <Link
      to={`/matches/${match.id}`}
      className={`ticker-match ticker-${match.status}`}
    >
      <StatusBadge
        status={
          match.status === "live"
            ? "live"
            : match.status === "finished"
              ? "finished"
              : "upcoming"
        }
      />
      <span className="ticker-team">
        <TeamCrest name={teamA.name} tag={teamA.tag} size={22} />
        <b>{teamA.tag}</b>
      </span>
      <span className="ticker-score">
        {upcoming ? t("ticker.versus") : `${match.scoreA} : ${match.scoreB}`}
      </span>
      <span className="ticker-team">
        <b>{teamB.tag}</b>
        <TeamCrest name={teamB.name} tag={teamB.tag} size={22} />
      </span>
      <small>{match.map}</small>
    </Link>
  );
}

export function MatchTicker() {
  const { t } = useLocale();
  const ordered = [...showcaseMatches].sort(
    (a, b) =>
      Number(b.status === "live") - Number(a.status === "live") ||
      a.startsAt.localeCompare(b.startsAt),
  );
  return (
    <section className="ticker" aria-label={t("ticker.label")}>
      <div className="ticker-title">
        <span className="status-pulse" aria-hidden="true" />
        {t("ticker.title")}
      </div>
      <div className="ticker-viewport">
        <div className="ticker-track">
          {ordered.map((match) => (
            <TickerMatch match={match} key={match.id} />
          ))}
          <div className="ticker-clone" aria-hidden="true" inert>
            {ordered.map((match) => (
              <TickerMatch match={match} key={match.id} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
