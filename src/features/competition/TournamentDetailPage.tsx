import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { tournamentIdPattern } from "../../../shared/checkin";
import { useSession } from "../../app/contexts";
import { StatusBadge } from "../../components/art/StatusBadge";
import { PageBanner } from "../../components/esports/PageBanner";
import { useLocale, type MessageKey } from "../../i18n";
import {
  useShowcaseMatchVisibility,
  useVisibleShowcaseTeams,
} from "../preview/store";
import { TeamCard } from "../teams/TeamCard";
import { gameLabels, useFormat } from "../showcase";
import type { MatchState } from "./bracket";
import { findTournamentSchedule } from "./matches";
import { BracketView } from "./BracketView";
import { GroupTable } from "./GroupTable";
import { MatchCard } from "./MatchCard";
import { useDemoMode } from "../../lib/demo-mode";
import {
  LoadState,
  TournamentCheckInPanel,
  useCheckIn,
} from "../extensions/checkin";

const tabs = [
  { value: "overview", key: "cmp.tab.overview" },
  { value: "bracket", key: "cmp.tab.bracket" },
  { value: "teams", key: "cmp.tab.teams" },
  { value: "matches", key: "cmp.tab.matches" },
] as const satisfies readonly { value: string; key: MessageKey }[];

type Tab = (typeof tabs)[number]["value"];

const prizeShares = [0.5, 0.3, 0.2] as const;

const groups: { state: MatchState; key: MessageKey }[] = [
  { state: "live", key: "status.live" },
  { state: "upcoming", key: "status.upcoming" },
  { state: "finished", key: "status.finished" },
];

export function TournamentDetailPage() {
  const { id = "" } = useParams();
  const { t } = useLocale();
  const format = useFormat();
  const [tab, setTab] = useState<Tab>("overview");
  const demo = useDemoMode();
  const schedule = demo ? findTournamentSchedule(id) : undefined;
  const { account } = useSession();
  const [query] = useSearchParams();
  const resource = useCheckIn(id);
  const participants = useVisibleShowcaseTeams(
    schedule?.tournament.participants,
  );
  const isMatchVisible = useShowcaseMatchVisibility();
  if (tournamentIdPattern.test(id)) {
    if (!resource.data)
      return (
        <div className="page-container section-page">
          <LoadState {...resource} />
        </div>
      );
    if (
      resource.data.window ||
      (account?.isAdmin && (!schedule || query.get("setup") === "1"))
    ) {
      return (
        <div className="page-container section-page tournament-detail">
          <Link className="text-button" to="/tournaments">
            {t("cmp.backToTournaments")}
          </Link>
          <h1 className="event-id">{id}</h1>
          <TournamentCheckInPanel
            key={id}
            tournamentId={id}
            state={resource.data}
            apply={resource.replace}
          />
        </div>
      );
    }
  }
  if (!schedule) {
    return (
      <div className="page-container section-page">
        <section className="panel">
          <h1>{t("cmp.tournamentMissing")}</h1>
          <Link to="/tournaments" className="button button-secondary">
            {t("cmp.backToTournaments")}
          </Link>
        </section>
      </div>
    );
  }
  const { tournament, robin, bracket } = schedule;
  const formatLabel = t(`cmp.format.${tournament.format}`, {
    count: tournament.bestOf,
  });
  const matches = schedule.matches.filter(
    (match) =>
      match.a.teamId &&
      match.b.teamId &&
      !match.bye &&
      isMatchVisible(match.a.teamId, match.b.teamId),
  );
  const filled = tournament.participants.length;
  const percent = Math.round((filled / tournament.slots) * 100);
  const action =
    tournament.status === "open"
      ? { to: "/teams", key: "home.ctaTeams" as const }
      : tournament.status === "live"
        ? { to: "/rankings", key: "tournaments.viewRankings" as const }
        : { to: "/guide", key: "home.ctaGuide" as const };
  return (
    <div className="page-container section-page tournament-detail">
      <PageBanner
        eyebrow={`${gameLabels[tournament.game]} · ${t("tournaments.sampleFormat", { format: formatLabel })}`}
        title={tournament.name}
        icon="trophy"
        tone={tournament.tone}
        backdrop={tournament.backdrop}
        stats={[
          {
            label: t("tournaments.prize"),
            value: format.money(tournament.prizePool),
          },
          {
            label: t("tournaments.slots"),
            value: `${filled}/${tournament.slots}`,
          },
          {
            label: t("tournaments.starts"),
            value: format.when(tournament.startsAt),
          },
        ]}
        actions={
          <>
            <StatusBadge status={tournament.status} />
            <Link to={action.to} className="button">
              {t(action.key)}
            </Link>
          </>
        }
      />
      <div className="tabs" role="group">
        {tabs.map((item) => (
          <button
            key={item.value}
            className={tab === item.value ? "active" : ""}
            aria-pressed={tab === item.value}
            onClick={() => setTab(item.value)}
          >
            {t(item.key)}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <div className="detail-grid">
          <section className="panel">
            <h2 className="section-title">{t("cmp.overview")}</h2>
            <dl className="detail-facts">
              <div>
                <dt>{t("cmp.format")}</dt>
                <dd>{formatLabel}</dd>
              </div>
              <div>
                <dt>{t("tournaments.starts")}</dt>
                <dd>{format.when(tournament.startsAt)}</dd>
              </div>
              <div>
                <dt>{t("cmp.game")}</dt>
                <dd>{gameLabels[tournament.game]}</dd>
              </div>
              <div>
                <dt>{t("tournaments.slots")}</dt>
                <dd>
                  {filled}/{tournament.slots}
                </dd>
              </div>
            </dl>
            <div
              className={`slots-bar${percent >= 100 ? " is-full" : ""}`}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={tournament.slots}
              aria-valuenow={filled}
              aria-label={t("tournaments.slots")}
            >
              <span style={{ width: `${percent}%` }} />
            </div>
          </section>
          <section className="panel">
            <h2 className="section-title">{t("cmp.prizes")}</h2>
            <ol className="prize-list">
              {prizeShares.map((share, index) => (
                <li key={share} className={`place-${index + 1}`}>
                  <span>{t("cmp.placeNumber", { number: index + 1 })}</span>
                  <b>
                    {format.money(Math.round(tournament.prizePool * share))}
                  </b>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {tab === "bracket" && (
        <>
          {tournament.status !== "live" && (
            <p className="muted">{t("cmp.provisional")}</p>
          )}
          {bracket && <BracketView bracket={bracket} />}
          {robin && <GroupTable robin={robin} />}
        </>
      )}
      {tab === "teams" && (
        <div className="card-grid cgp-stagger">
          {participants.map((team) => (
            <TeamCard key={team.id} team={team} />
          ))}
        </div>
      )}
      {tab === "matches" &&
        (matches.length === 0 ? (
          <p className="muted">{t("cmp.noMatches")}</p>
        ) : (
          groups.map((group) => {
            const items = matches.filter(
              (match) => match.state === group.state,
            );
            if (items.length === 0) return null;
            return (
              <section className="home-block" key={group.state}>
                <h2 className="section-title">{t(group.key)}</h2>
                <div className="card-grid cgp-stagger">
                  {items.map((match) => (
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
              </section>
            );
          })
        ))}
    </div>
  );
}
