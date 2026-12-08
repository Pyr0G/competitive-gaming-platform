import { useEffect, useState } from "react";
import type { Post, PostsResponse } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { useLocale, type MessageKey } from "../../i18n";
import { showcaseNews, useCopy, useFormat } from "../showcase";
import type { NewsTheme } from "../showcase/types";
import type { Slide } from "./NewsSlider";

export const newsThemeKeys: Record<NewsTheme, MessageKey> = {
  tournament: "news.tag.tournament",
  patch: "news.tag.patch",
  transfer: "news.tag.transfer",
  community: "news.tag.community",
  interview: "news.tag.interview",
  guide: "news.tag.guide",
};

export function usePosts() {
  const { request } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    request<PostsResponse>("/posts", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setPosts(result.posts);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request]);
  return { posts, loading };
}

export function useNewsSlides(limit = 6) {
  const { t, date } = useLocale();
  const copy = useCopy();
  const format = useFormat();
  const { posts, loading } = usePosts();
  const buildSlides = (): Slide[] => {
    const own: Slide[] = posts.slice(0, 3).map((post) => ({
      id: `post-${post.id}`,
      theme: "community",
      tag: t(newsThemeKeys.community),
      title: post.title,
      excerpt:
        post.body.length > 190 ? `${post.body.slice(0, 187)}…` : post.body,
      meta: `${date(post.createdAt)} · ${post.authorUsername}`,
      stats: [],
      teams: [],
      href: `/news/post-${post.id}`,
    }));
    const demo: Slide[] = showcaseNews.map((item) => ({
      id: item.id,
      theme: item.theme,
      tag: t(newsThemeKeys[item.theme]),
      title: copy(item.title),
      excerpt: copy(item.excerpt),
      meta: `${format.day(item.publishedAt)} · ${t("news.minRead", { count: item.readMinutes })}`,
      stats: item.stats.map((stat) => ({
        label: copy(stat.label),
        value: stat.value,
      })),
      teams: item.teams,
      href: `/news/${item.id}`,
    }));
    return [...own, ...demo].slice(0, limit);
  };
  return { slides: buildSlides(), posts, loading };
}
