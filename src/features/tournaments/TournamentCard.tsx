import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { gameLabels, useFormat, type ShowcaseTournament } from "../showcase";
import { useVisibleShowcaseTeams } from "../preview/store";

const actions = {
  live: { to: "/rankings", key: "tournaments.viewRankings" },
  open: { to: "/teams", key: "home.ctaTeams" },
  upcoming: { to: "/guide", key: "home.ctaGuide" },
} as const;

export function TournamentCard({
  tournament,
}: {
  tournament: ShowcaseTournament;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const filled = tournament.participants.length;
  const percent = Math.round((filled / tournament.slots) * 100);
  const full = filled >= tournament.slots;
  const crests = useVisibleShowcaseTeams(tournament.participants);
  const action = actions[tournament.status];
  return (
    <article className={`tournament-card cgp-lift tone-${tournament.tone}`}>
      <header className="tournament-banner">
        <ArtBackdrop variant={tournament.backdrop} tone={tournament.tone} />
        <div className="tournament-banner-top">
          <StatusBadge status={tournament.status} />
          <span className="game-chip">{gameLabels[tournament.game]}</span>
        </div>
        <EsportsIcon name="trophy" tone={tournament.tone} size={52} />
      </header>
      <div className="tournament-body">
        <h3>
          <Link to={`/tournaments/${tournament.id}`}>{tournament.name}</Link>
        </h3>
        <p className="muted">
          {t("tournaments.sampleFormat", {
            format: t(`cmp.format.${tournament.format}`, {
              count: tournament.bestOf,
            }),
          })}
        </p>
        <dl className="tournament-facts">
          <div>
            <EsportsIcon name="prize" tone="gold" size={30} plate={false} />
            <dt>{t("tournaments.prize")}</dt>
            <dd>{format.money(tournament.prizePool)}</dd>
          </div>
          <div>
            <EsportsIcon name="calendar" tone="cyan" size={30} plate={false} />
            <dt>{t("tournaments.starts")}</dt>
            <dd>{format.when(tournament.startsAt)}</dd>
          </div>
        </dl>
        <div className="slots">
          <div className="slots-head">
            <span>{t("tournaments.slots")}</span>
            <b>
              {filled}/{tournament.slots}
            </b>
          </div>
          <div
            className={`slots-bar${full ? " is-full" : ""}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={tournament.slots}
            aria-valuenow={filled}
            aria-label={t("tournaments.slots")}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
        <footer className="tournament-footer">
          <div className="crest-stack">
            {crests.slice(0, 5).map((team) => (
              <TeamCrest
                key={team.id}
                name={team.name}
                tag={team.tag}
                size={26}
                title={team.name}
              />
            ))}
            {crests.length > 5 && (
              <span className="crest-more">+{crests.length - 5}</span>
            )}
          </div>
          <Link to={action.to} className="card-link">
            {t(action.key)}
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </footer>
      </div>
    </article>
  );
}
