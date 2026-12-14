import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { StatusBadge } from "../../components/art/StatusBadge";
import { PageBanner } from "../../components/esports/PageBanner";
import { useLocale, type MessageKey } from "../../i18n";
import { MatchCard } from "../competition/MatchCard";
import { MatchTicker } from "../home/MatchTicker";
import { EmptyState } from "../../components/EmptyState";
import {
  useShowcaseTournaments,
  useVisibleShowcaseMatches,
} from "../preview/store";
import {
  gameLabels,
  useFormat,
  type Game,
  type ShowcaseTournament,
} from "../showcase";
import { TournamentCard } from "./TournamentCard";
import { TournamentDirectory } from "../extensions/checkin";

type StatusFilter = "all" | ShowcaseTournament["status"];

const statusFilters: { value: StatusFilter; key: MessageKey }[] = [
  { value: "all", key: "filters.all" },
  { value: "live", key: "status.live" },
  { value: "open", key: "status.open" },
  { value: "upcoming", key: "status.upcoming" },
];

export function TournamentsPage() {
  const { t } = useLocale();
  const format = useFormat();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [game, setGame] = useState<Game | "all">("all");
  const showcaseTournaments = useShowcaseTournaments();
  const visible = showcaseTournaments.filter(
    (item) =>
      (status === "all" || item.status === status) &&
      (game === "all" || item.game === game),
  );
  const featured = showcaseTournaments.find((item) => item.status === "live");
  const liveMatches = useVisibleShowcaseMatches().filter(
    (item) => item.status === "live" && item.tournamentId === featured?.id,
  );
  const schedule = [...showcaseTournaments]
    .filter((item) => item.status !== "live")
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const prize = showcaseTournaments.reduce(
    (sum, item) => sum + item.prizePool,
    0,
  );
  const freeSlots = showcaseTournaments
    .filter((item) => item.status === "open")
    .reduce((sum, item) => sum + item.slots - item.participants.length, 0);
  return (
    <div className="page-container section-page">
      <PageBanner
        eyebrow={t("nav.tournaments")}
        title={t("tournaments.title")}
        description={t("tournaments.help")}
        icon="trophy"
        tone="red"
        backdrop="hex"
        stats={
          showcaseTournaments.length
            ? [
                {
                  label: t("tournaments.statEvents"),
                  value: String(showcaseTournaments.length),
                },
                {
                  label: t("tournaments.statPrize"),
                  value: format.money(prize),
                },
                { label: t("tournaments.statSlots"), value: String(freeSlots) },
              ]
            : []
        }
      />
      <TournamentDirectory demo={showcaseTournaments.length > 0} />
      {showcaseTournaments.length > 0 && (
        <>
          <MatchTicker />
          {featured && (
            <section className={`featured-event tone-${featured.tone}`}>
              <ArtBackdrop variant={featured.backdrop} tone={featured.tone} />
              <div className="featured-copy">
                <StatusBadge status="live" />
                <h2>{featured.name}</h2>
                <p className="muted">
                  {gameLabels[featured.game]} ·{" "}
                  {format.money(featured.prizePool)}
                </p>
                <Link to={`/tournaments/${featured.id}`} className="button">
                  {t("cmp.viewDetails")}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <div className="featured-matches">
                {liveMatches.map((match) => (
                  <MatchCard
                    key={match.id}
                    match={{
                      id: match.id,
                      teamA: match.teamA,
                      teamB: match.teamB,
                      scoreA: match.scoreA,
                      scoreB: match.scoreB,
                      winner: null,
                      state: "live",
                    }}
                  />
                ))}
              </div>
            </section>
          )}
          <div className="filter-strip">
            <div
              className="chip-group"
              role="group"
              aria-label={t("tournaments.title")}
            >
              {statusFilters.map((item) => (
                <button
                  key={item.value}
                  className={`chip${status === item.value ? " is-active" : ""}`}
                  aria-pressed={status === item.value}
                  onClick={() => setStatus(item.value)}
                >
                  {t(item.key)}
                </button>
              ))}
            </div>
            <div className="chip-group" role="group" aria-label={t("cmp.game")}>
              {(["all", "cs2", "valorant"] as const).map((item) => (
                <button
                  key={item}
                  className={`chip${game === item ? " is-active" : ""}`}
                  aria-pressed={game === item}
                  onClick={() => setGame(item)}
                >
                  {item === "all" ? t("filters.all") : gameLabels[item]}
                </button>
              ))}
            </div>
          </div>
          {visible.length > 0 ? (
            <div className="card-grid cgp-stagger">
              {visible.map((item) => (
                <TournamentCard key={item.id} tournament={item} />
              ))}
            </div>
          ) : (
            <p className="muted">{t("tournaments.noMatches")}</p>
          )}
          <section className="home-block">
            <h2 className="section-title">{t("cmp.schedule")}</h2>
            {schedule.length === 0 && (
              <EmptyState
                compact
                icon="calendar"
                tone="cyan"
                title={t("empty.schedule")}
                help={t("empty.scheduleHelp")}
              />
            )}
            <ol className="schedule">
              {schedule.map((item) => (
                <li key={item.id}>
                  <EsportsIcon name="calendar" tone={item.tone} size={36} />
                  <div>
                    <Link to={`/tournaments/${item.id}`}>
                      <strong>{item.name}</strong>
                    </Link>
                    <small>
                      {gameLabels[item.game]} · {format.when(item.startsAt)}
                    </small>
                  </div>
                  <StatusBadge status={item.status} />
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
