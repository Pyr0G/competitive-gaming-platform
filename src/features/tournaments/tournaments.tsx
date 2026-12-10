import { useState } from "react";
import { PageBanner } from "../../components/esports/PageBanner";
import { useLocale, type MessageKey } from "../../i18n";
import { MatchTicker } from "../home/MatchTicker";
import {
  showcaseTournaments,
  useFormat,
  type ShowcaseTournament,
} from "../showcase";
import { TournamentCard } from "./TournamentCard";

type Filter = "all" | ShowcaseTournament["status"];

const filters: { value: Filter; key: MessageKey }[] = [
  { value: "all", key: "filters.all" },
  { value: "live", key: "status.live" },
  { value: "open", key: "status.open" },
  { value: "upcoming", key: "status.upcoming" },
];

export function TournamentsPage() {
  const { t } = useLocale();
  const format = useFormat();
  const [filter, setFilter] = useState<Filter>("all");
  const visible = showcaseTournaments.filter(
    (item) => filter === "all" || item.status === filter,
  );
  const prize = showcaseTournaments.reduce(
    (sum, item) => sum + item.prizePool,
    0,
  );
  const freeSlots = showcaseTournaments
    .filter((item) => item.status === "open")
    .reduce((sum, item) => sum + item.slots - item.filled, 0);
  return (
    <div className="page-container section-page">
      <PageBanner
        eyebrow={t("nav.tournaments")}
        title={t("tournaments.title")}
        description={t("tournaments.help")}
        icon="trophy"
        tone="red"
        backdrop="hex"
        stats={[
          {
            label: t("tournaments.statEvents"),
            value: String(showcaseTournaments.length),
          },
          { label: t("tournaments.statPrize"), value: format.money(prize) },
          { label: t("tournaments.statSlots"), value: String(freeSlots) },
        ]}
      />
      <MatchTicker />
      <div className="filter-strip">
        <div
          className="chip-group"
          role="group"
          aria-label={t("tournaments.title")}
        >
          {filters.map((item) => (
            <button
              key={item.value}
              className={`chip${filter === item.value ? " is-active" : ""}`}
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
            >
              {t(item.key)}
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
    </div>
  );
}
