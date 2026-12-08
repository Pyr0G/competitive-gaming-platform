import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Clock3 } from "lucide-react";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import {
  findShowcaseTeam,
  showcaseNews,
  useCopy,
  useFormat,
} from "../showcase";
import { showcaseNewsBody } from "../showcase/news-body";
import { NewsCover, newsTone } from "./NewsCover";
import { newsThemeKeys, usePosts } from "./slides";

export function NewsArticlePage() {
  const { id = "" } = useParams();
  const { t, date } = useLocale();
  const copy = useCopy();
  const format = useFormat();
  const { posts, loading } = usePosts();
  const showcase = showcaseNews.find((item) => item.id === id);
  const post = id.startsWith("post-")
    ? posts.find((item) => `post-${item.id}` === id)
    : undefined;
  if (!showcase && !post && loading) return <Loading />;
  if (!showcase && !post)
    return (
      <div className="empty-state">
        <h1>{t("news.notFound")}</h1>
        <Link to="/" className="button">
          {t("nav.home")}
        </Link>
      </div>
    );
  const theme = showcase?.theme ?? "community";
  const title = showcase ? copy(showcase.title) : post!.title;
  const meta = showcase
    ? `${format.day(showcase.publishedAt)} · ${t("news.minRead", { count: showcase.readMinutes })}`
    : `${date(post!.createdAt)} · ${post!.authorUsername}`;
  const paragraphs = showcase
    ? [
        copy(showcase.excerpt),
        ...(showcaseNewsBody[showcase.id] ?? []).map(copy),
      ]
    : [post!.body];
  const teams = (showcase?.teams ?? [])
    .map((teamId) => findShowcaseTeam(teamId))
    .filter((team) => team !== undefined);
  const related = showcaseNews.filter((item) => item.id !== id).slice(0, 4);
  return (
    <div className={`page-container article-page tone-${newsTone(theme)}`}>
      <Link to="/" className="article-back">
        <ArrowLeft size={16} />
        {t("news.back")}
      </Link>
      <header className="article-hero">
        <NewsCover theme={theme} teams={showcase?.teams ?? []} />
        <div className="news-main-shade" />
        <div className="article-hero-copy">
          <div className="news-main-top">
            <span className="news-tag">{t(newsThemeKeys[theme])}</span>
            <small>
              <Clock3 size={13} aria-hidden="true" /> {meta}
            </small>
          </div>
          <h1>{title}</h1>
        </div>
      </header>
      {showcase && (
        <dl className="news-stats article-stats">
          {showcase.stats.map((stat) => (
            <div key={copy(stat.label)}>
              <dd>{stat.value}</dd>
              <dt>{copy(stat.label)}</dt>
            </div>
          ))}
        </dl>
      )}
      <div className="article-layout">
        <div className="article-body">
          {paragraphs.map((paragraph, index) => (
            <p key={index} className="user-content">
              {paragraph}
            </p>
          ))}
          {teams.length > 0 && (
            <div className="article-teams">
              <h2>{t("news.teams")}</h2>
              <div>
                {teams.map((team) => (
                  <Link key={team.id} to={`/teams/${team.id}`}>
                    <TeamCrest name={team.name} tag={team.tag} size={36} />
                    {team.name}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
        <aside className="article-related">
          <h2>{t("news.more")}</h2>
          {related.map((item) => (
            <Link
              key={item.id}
              to={`/news/${item.id}`}
              className={`tone-${newsTone(item.theme)}`}
            >
              <small>{t(newsThemeKeys[item.theme])}</small>
              <strong>{copy(item.title)}</strong>
            </Link>
          ))}
        </aside>
      </div>
    </div>
  );
}
