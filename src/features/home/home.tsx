import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Trophy,
  Users,
  UserRoundSearch,
} from "lucide-react";
import type { Post, PostsResponse } from "../../../shared/contracts";
import { RequestError } from "../../lib/api";
import { BrandLogo } from "../../components/BrandLogo";
import {
  CrosshairMark,
  RankMark,
  TrophyMark,
} from "../../components/icons/Marks";
import {
  LivePill,
  RailLink,
  SectionEyebrow,
} from "../../components/esports/primitives";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import { NewsPortal } from "./news";

type MarkComponent = ComponentType<SVGProps<SVGSVGElement> & { title?: string }>;

const shortcuts: {
  to: string;
  key:
    | "nav.tournaments"
    | "nav.teams"
    | "nav.recruitment"
    | "nav.rankings";
  Mark: MarkComponent | typeof Users;
  lucide?: boolean;
}[] = [
  { to: "/tournaments", key: "nav.tournaments", Mark: TrophyMark },
  { to: "/teams", key: "nav.teams", Mark: CrosshairMark },
  { to: "/recruitment", key: "nav.recruitment", Mark: Users, lucide: true },
  { to: "/rankings", key: "nav.rankings", Mark: RankMark },
];

const rails = [
  {
    key: "home.rail.find" as const,
    hint: "home.rail.findHint" as const,
    index: "01",
    to: "/recruitment",
    art: "/home/rail-find.jpg",
  },
  {
    key: "home.rail.build" as const,
    hint: "home.rail.buildHint" as const,
    index: "02",
    to: "/teams",
    art: "/home/rail-build.jpg",
  },
  {
    key: "home.rail.compete" as const,
    hint: "home.rail.competeHint" as const,
    index: "03",
    to: "/tournaments",
    art: "/home/rail-compete.jpg",
  },
];

export function HomePage() {
  const { t } = useLocale();
  const { request, account } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<PostsResponse>("/posts", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setPosts(result.posts);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request]);
  return (
    <div className="page-container home-page">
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
          <div className="home-hero-copy cgp-enter">
            <div className="home-hero-brand">
              <BrandLogo variant="full" />
            </div>
            <SectionEyebrow>{t("home.stageEyebrow")}</SectionEyebrow>
            <div className="home-hero-kicker">
              <LivePill label={t("home.liveDesk")} />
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
                    <UserRoundSearch size={17} />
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
                <Trophy size={17} />
                {t("home.ctaGuide")}
              </Link>
            </div>
          </div>
          <nav className="home-hero-rails" aria-label={t("home.rails")}>
            {rails.map((rail) => (
              <RailLink
                key={rail.key}
                to={rail.to}
                index={rail.index}
                title={t(rail.key)}
                hint={t(rail.hint)}
                art={rail.art}
              />
            ))}
          </nav>
        </div>
      </section>

      <section
        className="home-news-shell cgp-enter cgp-enter-delay-1"
        id="updates"
      >
        <NewsPortal
          posts={posts}
          loading={loading}
          error={error}
          adminSlot={
            account?.isAdmin ? (
              <div className="admin-inline">
                <Link
                  to="/admin"
                  className="button button-secondary button-small"
                >
                  {t("admin.manageUpdates")}
                </Link>
              </div>
            ) : null
          }
        />
      </section>

      <section className="home-shortcuts cgp-enter cgp-enter-delay-2">
        {shortcuts.map(({ to, key, Mark, lucide }) => (
          <Link to={to} className="home-shortcut panel cgp-hover-lift" key={to}>
            {lucide ? (
              <Users size={22} />
            ) : (
              <Mark className="cgp-mark" />
            )}
            <span>{t(key)}</span>
            <small>{t("home.open")}</small>
          </Link>
        ))}
      </section>
    </div>
  );
}
