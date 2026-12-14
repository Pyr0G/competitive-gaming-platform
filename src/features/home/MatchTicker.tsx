import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import type { ShowcaseMatch } from "../showcase";
import {
  useShowcaseTeamLookup,
  useVisibleShowcaseMatches,
} from "../preview/store";

function TickerMatch({ match }: { match: ShowcaseMatch }) {
  const { t } = useLocale();
  const getTeam = useShowcaseTeamLookup();
  const teamA = getTeam(match.teamA);
  const teamB = getTeam(match.teamB);
  if (!teamA || !teamB) return null;
  const upcoming = match.status === "upcoming";
  const summary = (
    <>
      <StatusBadge status={match.status} />
      <span className="ticker-team">
        <TeamCrest
          name={teamA.name}
          tag={teamA.tag}
          size={22}
          title={teamA.name}
        />
        <b>{teamA.tag}</b>
      </span>
      <span className="ticker-score">
        {upcoming ? t("ticker.versus") : `${match.scoreA} : ${match.scoreB}`}
      </span>
      <span className="ticker-team">
        <b>{teamB.tag}</b>
        <TeamCrest
          name={teamB.name}
          tag={teamB.tag}
          size={22}
          title={teamB.name}
        />
      </span>
      <small>{t("cmp.bestOf", { count: match.bestOf })}</small>
    </>
  );
  return (
    <Link
      to={`/matches/${match.id}`}
      className={`ticker-match ticker-${match.status}`}
    >
      <span className="ticker-item">{summary}</span>
      <span className="ticker-item ticker-clone" aria-hidden="true">
        {summary}
      </span>
    </Link>
  );
}

export function MatchTicker() {
  const { t } = useLocale();
  const ordered = useVisibleShowcaseMatches().sort(
    (a, b) =>
      Number(b.status === "live") - Number(a.status === "live") ||
      a.startsAt.localeCompare(b.startsAt),
  );
  return (
    <section className="ticker" aria-label={t("ticker.label")}>
      <div className="ticker-title">{t("ticker.title")}</div>
      {ordered.length > 0 ? (
        <div className="ticker-viewport">
          <div className="ticker-track">
            {ordered.map((match) => (
              <TickerMatch match={match} key={match.id} />
            ))}
          </div>
        </div>
      ) : (
        <div className="ticker-empty">
          <span>{t("empty.ticker")}</span>
          <Link to="/tournaments">{t("empty.ctaTournaments")}</Link>
        </div>
      )}
    </section>
  );
}
