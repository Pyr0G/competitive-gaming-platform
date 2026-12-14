import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Clock3 } from "lucide-react";
import type { PostResponse } from "../../../shared/contracts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { useCopy } from "../showcase";
import { showcaseNewsBody } from "../showcase/news-body";
import { useShowcaseNews, useVisibleShowcaseTeams } from "../preview/store";
import { NewsCover, newsTone } from "./NewsCover";
import type { Slide } from "./NewsSlider";
import { useStorySlides } from "./slides";
import { useNewsRequest } from "./useNewsRequest";

export function NewsArticlePage() {
  const { id = "" } = useParams();
  const copy = useCopy();
  const { fromSample } = useStorySlides();
  const showcaseNews = useShowcaseNews();
  const showcase = showcaseNews.find((item) => item.id === id);
  if (showcase) {
    const slide = fromSample(showcase);
    return (
      <Article
        slide={slide}
        paragraphs={[slide.excerpt, ...(showcaseNewsBody[id] ?? []).map(copy)]}
      />
    );
  }
  const postId = /^post-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(
    id,
  )?.[1];
  if (postId) return <PublishedArticle key={postId} id={postId} />;
  return <MissingArticle />;
}

function MissingArticle() {
  const { t } = useLocale();
  return (
    <div className="empty-state">
      <h1>{t("news.notFound")}</h1>
      <Link to="/" className="button">
        {t("nav.home")}
      </Link>
    </div>
  );
}

function PublishedArticle({ id }: { id: string }) {
  const { t } = useLocale();
  const { fromPost } = useStorySlides();
  const { state, retry } = useNewsRequest<PostResponse>(
    `/posts/${encodeURIComponent(id)}`,
  );
  if (state.status === "loading") return <Loading />;
  if (state.status === "error") {
    if (state.error.status === 404) return <MissingArticle />;
    return (
      <div className="empty-state">
        <Alert code={state.error.code} />
        <button className="button" onClick={retry}>
          {t("common.retry")}
        </button>
        <Link to="/">{t("news.back")}</Link>
      </div>
    );
  }
  const { post } = state.data;
  return <Article slide={fromPost(post)} paragraphs={[post.body]} />;
}

function Article({
  slide,
  paragraphs,
}: {
  slide: Slide;
  paragraphs: string[];
}) {
  const { t } = useLocale();
  const { fromSample } = useStorySlides();
  const teams = useVisibleShowcaseTeams(slide.teams);
  const related = useShowcaseNews()
    .filter((item) => item.id !== slide.id)
    .slice(0, 4)
    .map(fromSample);
  return (
    <div
      className={`page-container article-page tone-${newsTone(slide.theme)}`}
    >
      <Link to="/" className="article-back">
        <ArrowLeft size={16} />
        {t("news.back")}
      </Link>
      <header className="article-hero">
        <NewsCover
          theme={slide.theme}
          teams={slide.teams}
          bannerUrl={slide.bannerUrl}
          cover={slide.cover}
        />
        <div className="news-main-shade" />
        <div className="article-hero-copy">
          <div className="news-main-top">
            <span className="news-tag">{slide.tag}</span>
            <small>
              <Clock3 size={13} aria-hidden="true" /> {slide.meta}
            </small>
          </div>
          <h1>{slide.title}</h1>
        </div>
      </header>
      {slide.stats.length > 0 && (
        <dl className="news-stats article-stats">
          {slide.stats.map((stat) => (
            <div key={stat.label}>
              <dd>{stat.value}</dd>
              <dt>{stat.label}</dt>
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
              to={item.href}
              className={`tone-${newsTone(item.theme)}`}
            >
              <small>{item.tag}</small>
              <strong>{item.title}</strong>
            </Link>
          ))}
        </aside>
      </div>
    </div>
  );
}
