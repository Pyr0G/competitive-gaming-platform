import type { ReactNode } from "react";
import { Clock3, Newspaper } from "lucide-react";
import type { Post } from "../../../shared/contracts";
import { postBannerUrl } from "../../../shared/post-banner";
import { BroadcastMark } from "../../components/icons/Marks";
import {
  FrameCard,
  NewsSkeleton,
  SectionEyebrow,
  StatusChip,
} from "../../components/esports/primitives";
import { useLocale } from "../../i18n";
import { Alert } from "../../components/ui";

function readingMinutes(body: string): number {
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 180));
}

function categoryFor(post: Post): "update" | "patch" | "community" {
  const hay = `${post.title} ${post.body}`.toLowerCase();
  if (/(patch|update|notes|wersja|zmian)/.test(hay)) return "patch";
  if (/(community|spotkanie|event|turniej|cup)/.test(hay)) return "community";
  return "update";
}

export function NewsPortal({
  posts,
  loading,
  error,
  adminSlot,
}: {
  posts: Post[];
  loading: boolean;
  error: string;
  adminSlot?: ReactNode;
}) {
  const { t, date } = useLocale();
  const featured = posts[0] ?? null;
  const rest = posts.slice(1, 5);
  if (loading) return <NewsSkeleton />;
  if (error) return <Alert code={error} />;
  if (!featured) {
    return (
      <FrameCard className="cgp-news-empty">
        <BroadcastMark className="cgp-mark cgp-mark-lg" />
        <h3>{t("home.newsEmpty")}</h3>
        <p className="muted">{t("home.newsEmptyHelp")}</p>
      </FrameCard>
    );
  }
  const featuredBanner =
    postBannerUrl(featured.bannerUrl) || "/esports/news-hero.jpg";
  const featuredCategory = categoryFor(featured);
  return (
    <div className="cgp-news-portal">
      <header className="cgp-news-header">
        <div>
          <SectionEyebrow>{t("home.newsEyebrow")}</SectionEyebrow>
          <h2>{t("home.news")}</h2>
          <p className="muted">{t("home.newsHelp")}</p>
          {adminSlot}
        </div>
        <Newspaper size={22} />
      </header>
      <div className="cgp-news-layout">
        <article className="cgp-news-hero cgp-hover-lift cgp-enter">
          <div className="cgp-news-hero-media">
            <img src={featuredBanner} alt="" decoding="async" />
            <div className="cgp-news-hero-shade" />
            <StatusChip tone="accent">{t(`home.newsTag.${featuredCategory}`)}</StatusChip>
          </div>
          <div className="cgp-news-hero-copy">
            <p className="cgp-news-meta">
              <span>{date(featured.createdAt)}</span>
              <span>·</span>
              <span>{featured.authorUsername}</span>
              <span>·</span>
              <span className="cgp-news-read">
                <Clock3 size={14} />
                {t("home.newsRead", { minutes: readingMinutes(featured.body) })}
              </span>
              {featured.updatedAt !== featured.createdAt ? (
                <>
                  <span>·</span>
                  <span>
                    {t("home.newsEdited", { date: date(featured.updatedAt) })}
                  </span>
                </>
              ) : null}
            </p>
            <h3>{featured.title}</h3>
            <p className="user-content">{featured.body}</p>
          </div>
        </article>
        <div className="cgp-news-side">
          {rest.map((post, index) => {
            const banner = postBannerUrl(post.bannerUrl);
            const tag = categoryFor(post);
            return (
              <article
                className={`cgp-news-card cgp-hover-lift cgp-enter cgp-enter-delay-${Math.min(index + 1, 3)}`}
                key={post.id}
              >
                <div className="cgp-news-card-media">
                  <img
                    src={banner || "/esports/badge-news.jpg"}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="cgp-news-card-copy">
                  <StatusChip tone={tag === "patch" ? "warn" : "neutral"}>
                    {t(`home.newsTag.${tag}`)}
                  </StatusChip>
                  <h4>{post.title}</h4>
                  <p className="cgp-news-meta">
                    <span>{date(post.createdAt)}</span>
                    <span>·</span>
                    <span className="cgp-news-read">
                      <Clock3 size={13} />
                      {t("home.newsRead", {
                        minutes: readingMinutes(post.body),
                      })}
                    </span>
                  </p>
                  <p className="user-content">{post.body}</p>
                </div>
              </article>
            );
          })}
          {rest.length === 0 ? (
            <FrameCard className="cgp-news-side-empty">
              <p className="muted">{t("home.newsMoreSoon")}</p>
            </FrameCard>
          ) : null}
        </div>
      </div>
    </div>
  );
}
