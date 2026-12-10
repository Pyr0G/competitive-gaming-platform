import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ImageDown, Link2 } from "lucide-react";
import { showFlash } from "../../components/Flash";
import { useDemoMode } from "../../lib/demo-mode";
import { MatchLobbyPanel } from "../extensions/checkin";
import { ResultCardDialog } from "./ResultCardDialog";
import type { ResultCardData } from "./result-card";
import { StatusBadge } from "../../components/art/StatusBadge";
import { RankBadge } from "../../components/art/RankBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useShowcaseTeamLookup } from "../preview/store";
import {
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
  const getTeam = useShowcaseTeamLookup();
  const demo = useDemoMode();
  const [card, setCard] = useState<ResultCardData | null>(null);
  const match = demo ? resolveMatch(id) : null;
  const teamA = getTeam(match?.teamA ?? null);
  const teamB = getTeam(match?.teamB ?? null);
  if (!match || (match.teamA && !teamA) || (match.teamB && !teamB)) {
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
  const tournament = findShowcaseTournament(match.tournamentId);
  const maps = mapResults(match);
  const stage = t(`cmp.stage.${match.label}`, { number: match.round + 1 });
  const publicUrl = `${location.origin}/matches/${encodeURIComponent(match.id)}`;
  function openCard() {
    if (!match || !teamA || !teamB) return;
    const finished = match.state === "finished";
    setCard({
      id: match.id,
      tournament: tournament?.name ?? t("cmp.sampleMatch"),
      stage: `${stage} · ${t("cmp.bestOf", { count: match.bestOf })}`,
      date: format.when(match.startsAt),
      badge: t(finished ? "resultCard.verified" : "resultCard.live"),
      verified: finished,
      teamA: { name: teamA.name, tag: teamA.tag, score: match.scoreA ?? 0 },
      teamB: { name: teamB.name, tag: teamB.tag, score: match.scoreB ?? 0 },
      maps,
      footer: publicUrl.replace(/^https?:\/\//, ""),
      note: t("cmp.sampleMatch"),
    });
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      showFlash("resultCard.linkCopied");
    } catch {
      showFlash("resultCard.linkManual", { url: publicUrl });
    }
  }
  const canShare = Boolean(
    teamA && teamB && match.scoreA !== null && match.scoreB !== null,
  );
  return (
    <div className="page-container section-page match-page">
      <header className="scoreboard">
        <div className="scoreboard-meta">
          <strong>{t("cmp.sampleMatch")}</strong>
          <StatusBadge status={statusOf(match)} />
          {tournament && (
            <Link to={`/tournaments/${tournament.id}`}>{tournament.name}</Link>
          )}
          <span className="muted">
            {stage}
            {` · ${t("cmp.bestOf", { count: match.bestOf })}`}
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
        <div className="scoreboard-share">
          <button className="button" disabled={!canShare} onClick={openCard}>
            <ImageDown size={16} aria-hidden="true" />
            {t("resultCard.open")}
          </button>
          <button
            className="button button-secondary"
            onClick={() => void copyLink()}
          >
            <Link2 size={16} aria-hidden="true" />
            {t("resultCard.copyLink")}
          </button>
        </div>
      </header>
      <MatchLobbyPanel matchId={match.id} />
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
      {card && <ResultCardDialog data={card} close={() => setCard(null)} />}
    </div>
  );
}
