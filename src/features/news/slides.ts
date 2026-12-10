import type { Post, PostTag, PostsResponse } from "../../../shared/contracts";
import { retainedPlayerName, useLocale, type MessageKey } from "../../i18n";
import { useShowcaseNews } from "../preview/store";
import { useCopy, useFormat } from "../showcase";
import type { NewsTheme, ShowcaseNews } from "../showcase/types";
import type { Slide } from "./NewsSlider";
import { useNewsRequest } from "./useNewsRequest";

const newsThemeKeys: Record<NewsTheme, MessageKey> = {
  tournament: "news.tag.tournament",
  patch: "news.tag.patch",
  transfer: "news.tag.transfer",
  community: "news.tag.community",
  interview: "news.tag.interview",
  guide: "news.tag.guide",
};

export const postThemes: Record<PostTag, NewsTheme> = {
  update: "community",
  tournament: "tournament",
  patch: "patch",
  announcement: "interview",
};

export const postTagKeys: Record<PostTag, MessageKey> = {
  update: "news.postTag.update",
  tournament: "news.postTag.tournament",
  patch: "news.postTag.patch",
  announcement: "news.postTag.announcement",
};

export function useStorySlides() {
  const { t, date } = useLocale();
  const copy = useCopy();
  const format = useFormat();
  function fromPost(post: Post): Slide {
    const meta = [
      date(post.createdAt),
      retainedPlayerName(post.authorUsername, t),
    ];
    if (post.updatedAt !== post.createdAt)
      meta.push(t("home.newsEdited", { date: date(post.updatedAt) }));
    return {
      id: `post-${post.id}`,
      theme: postThemes[post.tag],
      tag: t(postTagKeys[post.tag]),
      title: post.title,
      bannerUrl: post.bannerUrl,
      cover: post.cover,
      excerpt:
        post.body.length > 190 ? `${post.body.slice(0, 187)}…` : post.body,
      meta: meta.join(" · "),
      stats: [],
      teams: [],
      href: `/news/post-${post.id}`,
    };
  }
  function fromSample(item: ShowcaseNews): Slide {
    return {
      id: item.id,
      theme: item.theme,
      tag: t("news.sampleTag", { category: t(newsThemeKeys[item.theme]) }),
      title: copy(item.title),
      excerpt: copy(item.excerpt),
      meta: `${format.day(item.publishedAt)} · ${t("news.minRead", { count: item.readMinutes })}`,
      stats: item.stats.map((stat) => ({
        label: copy(stat.label),
        value: stat.value,
      })),
      teams: item.teams,
      href: `/news/${item.id}`,
    };
  }
  return { fromPost, fromSample };
}

export function useNewsSlides() {
  const { state, retry } = useNewsRequest<PostsResponse>("/posts");
  const { fromPost, fromSample } = useStorySlides();
  const showcaseNews = useShowcaseNews();
  const posts = state.status === "ready" ? state.data.posts : [];
  const slides = [
    ...posts.map(fromPost),
    ...showcaseNews.slice(0, Math.max(0, 6 - posts.length)).map(fromSample),
  ];
  return { slides, state, retry };
}
