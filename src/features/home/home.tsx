import { Link } from "react-router-dom";
import { ArrowUpRight, Users } from "lucide-react";
import { BrandLogo } from "../../components/BrandLogo";
import { EsportsIcon, type IconName } from "../../components/art/EsportsIcon";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import { Alert, Loading } from "../../components/ui";
import { NewsSlider } from "../news/NewsSlider";
import { useNewsSlides } from "../news/slides";
import { TournamentCard } from "../tournaments/TournamentCard";
import { winRate } from "../showcase";
import {
  useShowcaseTournaments,
  useVisibleShowcaseTeams,
} from "../preview/store";
import { EmptyState } from "../../components/EmptyState";
import { MatchTicker } from "./MatchTicker";

const shortcuts = [
  {
    to: "/tournaments",
    key: "nav.tournaments",
    hint: "home.tileTournaments",
    icon: "trophy",
    tone: "red",
  },
  {
    to: "/teams",
    key: "nav.teams",
    hint: "home.tileTeams",
    icon: "teams",
    tone: "cyan",
  },
  {
    to: "/recruitment",
    key: "nav.recruitment",
    hint: "home.tileRecruitment",
    icon: "recruit",
    tone: "green",
  },
  {
    to: "/rankings",
    key: "nav.rankings",
    hint: "home.tileRankings",
    icon: "ranking",
    tone: "gold",
  },
] as const satisfies readonly {
  to: string;
  key: string;
  hint: string;
  icon: IconName;
  tone: "red" | "cyan" | "green" | "gold";
}[];
const rails = [
  {
    key: "home.rail.find",
    hint: "home.rail.findHint",
    index: "01",
    to: "/recruitment",
    art: "/home/rail-find.jpg",
  },
  {
    key: "home.rail.build",
    hint: "home.rail.buildHint",
    index: "02",
    to: "/teams",
    art: "/home/rail-build.jpg",
  },
  {
    key: "home.rail.compete",
    hint: "home.rail.competeHint",
    index: "03",
    to: "/tournaments",
    art: "/home/rail-compete.jpg",
  },
] as const;

export function HomePage() {
  const { t } = useLocale();
  const { account } = useSession();
  const { slides, state, retry } = useNewsSlides();
  const featured = useShowcaseTournaments().filter(
    (item) => item.status !== "upcoming",
  );
  const topTeams = useVisibleShowcaseTeams()
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 5);
  return (
    <div className="page-container home-page">
      <MatchTicker />
      <section className="home-hero">
        <img
          className="home-hero-art"
          src="/home/hero.jpg"
          alt=""
          width={1600}
          height={900}
          decoding="async"
          fetchPriority="high"
        />
        <div className="home-hero-shade" />
        <div className="home-hero-main">
          <div className="home-hero-copy">
            <div className="home-hero-brand">
              <BrandLogo variant="full" />
            </div>
            <h1>{t("home.title")}</h1>
            <p className="section-description">{t("home.lead")}</p>
            <div className="home-actions">
              {account ? (
                <>
                  <Link to="/teams" className="button">
                    <Users size={17} />
                    {t("home.ctaTeams")}
                  </Link>
                  <Link to="/recruitment" className="button button-secondary">
                    {t("home.ctaRecruit")}
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/teams" className="button">
                    <Users size={17} />
                    {t("home.ctaStartTeam")}
                  </Link>
                  <Link to="/register" className="button button-secondary">
                    <ArrowUpRight size={17} />
                    {t("home.ctaJoin")}
                  </Link>
                </>
              )}
              <Link to="/guide" className="button button-secondary">
                {t("home.ctaGuide")}
              </Link>
            </div>
          </div>
          <nav className="home-hero-rails" aria-label={t("home.rails")}>
            {rails.map((rail) => (
              <Link className="home-hero-rail" to={rail.to} key={rail.key}>
                <img
                  src={rail.art}
                  alt=""
                  width={240}
                  height={240}
                  decoding="async"
                  loading="lazy"
                />
                <span className="home-hero-rail-copy">
                  <small>{rail.index}</small>
                  <strong>{t(rail.key)}</strong>
                  <em>{t(rail.hint)}</em>
                </span>
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <section className="home-block" id="updates">
        <header className="home-block-head">
          <div>
            <span className="home-block-eyebrow">{t("home.newsEyebrow")}</span>
            <h2>{t("home.news")}</h2>
          </div>
          {account?.isAdmin && (
            <Link to="/admin" className="button button-secondary button-small">
              {t("admin.manageUpdates")}
            </Link>
          )}
        </header>
        {state.status === "loading" && <Loading />}
        {state.status === "error" && (
          <div>
            <Alert code={state.error.code} />
            <button className="button button-secondary" onClick={retry}>
              {t("common.retry")}
            </button>
          </div>
        )}
        {state.status === "ready" && (
          <>
            {state.data.posts.length === 0 && (
              <div className="home-news-empty">
                <h3>{t("home.newsEmpty")}</h3>
                <p className="muted">{t("home.newsEmptyHelp")}</p>
              </div>
            )}
            <NewsSlider slides={slides} />
          </>
        )}
      </section>

      <section className="home-block">
        <header className="home-block-head">
          <div>
            <span className="home-block-eyebrow">{t("home.liveEyebrow")}</span>
            <h2>{t("home.liveTitle")}</h2>
          </div>
          <Link to="/tournaments" className="card-link">
            {t("home.allTournaments")}
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </header>
        {featured.length > 0 ? (
          <div className="card-grid cgp-stagger">
            {featured.slice(0, 3).map((item) => (
              <TournamentCard tournament={item} key={item.id} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon="trophy"
            tone="red"
            title={t("empty.tournaments")}
            help={t("empty.tournamentsHelp")}
            actions={[
              { to: "/teams", label: t("empty.ctaTeam"), primary: true },
              { to: "/guide", label: t("empty.ctaGuide") },
            ]}
          />
        )}
      </section>

      <section className="home-block">
        <header className="home-block-head">
          <div>
            <span className="home-block-eyebrow">{t("home.topEyebrow")}</span>
            <h2>{t("home.topTitle")}</h2>
          </div>
          <Link to="/rankings" className="card-link">
            {t("home.fullRanking")}
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </header>
        {topTeams.length === 0 && (
          <EmptyState
            icon="ranking"
            tone="gold"
            title={t("empty.rankings")}
            help={t("empty.rankingsHelp")}
            actions={[
              { to: "/teams", label: t("empty.ctaTeam"), primary: true },
              { to: "/recruitment", label: t("empty.ctaRecruit") },
            ]}
          />
        )}
        <ol className="top-strip cgp-stagger">
          {topTeams.map((team, index) => (
            <li key={team.id}>
              <Link
                to={`/teams/${team.id}`}
                className="top-strip-item cgp-lift"
              >
                <span className="top-strip-place">{index + 1}</span>
                <TeamCrest name={team.name} tag={team.tag} size={52} />
                <strong>{team.name}</strong>
                <small>
                  {team.rating} · {winRate(team)}%
                </small>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-tiles">
        {shortcuts.map(({ to, key, hint, icon, tone }) => (
          <Link to={to} className="home-tile cgp-lift" key={to}>
            <EsportsIcon name={icon} tone={tone} size={56} />
            <div>
              <strong>{t(key)}</strong>
              <small>{t(hint)}</small>
            </div>
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        ))}
      </section>
    </div>
  );
}
