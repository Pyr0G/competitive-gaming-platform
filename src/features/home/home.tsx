import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Newspaper,
  Trophy,
  Users,
  UserRoundSearch,
  ChartNoAxesColumnIncreasing,
} from "lucide-react";
import type { Post, PostsResponse } from "../../../shared/contracts";
import { RequestError } from "../../lib/api";
import { postBannerUrl } from "../../../shared/post-banner";
import { BrandLogo } from "../../components/BrandLogo";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import { Alert, Loading } from "../../components/ui";

const shortcuts = [
  { to: "/tournaments", key: "nav.tournaments", icon: Trophy },
  { to: "/teams", key: "nav.teams", icon: Users },
  { to: "/recruitment", key: "nav.recruitment", icon: UserRoundSearch },
  {
    to: "/rankings",
    key: "nav.rankings",
    icon: ChartNoAxesColumnIncreasing,
  },
] as const;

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
  const { t, date } = useLocale();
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
  const featured = posts[0] ?? null;
  const rest = posts.slice(1, 4);
  const featuredBannerSrc = postBannerUrl(featured?.bannerUrl);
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

      <section className="home-news panel" id="updates">
        <header className="home-section-header">
          <div>
            <h2>{t("home.news")}</h2>
            <p className="muted">{t("home.newsHelp")}</p>
            {account?.isAdmin && (
              <div className="admin-inline">
                <Link
                  to="/admin"
                  className="button button-secondary button-small"
                >
                  {t("admin.manageUpdates")}
                </Link>
              </div>
            )}
          </div>
          <Newspaper size={22} />
        </header>
        {loading ? (
          <Loading />
        ) : error ? (
          <Alert code={error} />
        ) : featured ? (
          <div className="home-news-grid">
            <article className="home-news-featured">
              {featuredBannerSrc && (
                <img className="post-banner" src={featuredBannerSrc} alt="" />
              )}
              <p className="muted">
                {date(featured.createdAt)} · {featured.authorUsername}
                {featured.updatedAt !== featured.createdAt
                  ? ` · ${t("home.newsEdited", { date: date(featured.updatedAt) })}`
                  : ""}
              </p>
              <h3>{featured.title}</h3>
              <p className="user-content">{featured.body}</p>
            </article>
            {rest.length > 0 && (
              <div className="home-news-list">
                {rest.map((post) => {
                  const bannerSrc = postBannerUrl(post.bannerUrl);
                  return (
                    <article key={post.id}>
                      {bannerSrc && (
                        <img className="post-banner" src={bannerSrc} alt="" />
                      )}
                      <p className="muted">
                        {date(post.createdAt)}
                        {post.updatedAt !== post.createdAt
                          ? ` · ${t("home.newsEdited", { date: date(post.updatedAt) })}`
                          : ""}
                      </p>
                      <h4>{post.title}</h4>
                      <p className="user-content">{post.body}</p>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="home-news-empty">
            <Newspaper size={28} />
            <h3>{t("home.newsEmpty")}</h3>
            <p className="muted">{t("home.newsEmptyHelp")}</p>
          </div>
        )}
      </section>

      <section className="home-shortcuts">
        {shortcuts.map(({ to, key, icon: Icon }) => (
          <Link to={to} className="home-shortcut panel" key={to}>
            <Icon size={20} />
            <span>{t(key)}</span>
            <ChevronLabel />
          </Link>
        ))}
      </section>
    </div>
  );
}

function ChevronLabel() {
  const { t } = useLocale();
  return <small>{t("home.open")}</small>;
}
