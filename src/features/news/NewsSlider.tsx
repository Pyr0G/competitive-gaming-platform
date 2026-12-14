import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import { useLocale } from "../../i18n";
import { useReducedMotion } from "../../lib/motion";
import { NewsCover, newsTone } from "./NewsCover";
import type { BackdropVariant } from "../../components/art/ArtBackdrop";
import type { NewsTheme } from "../showcase/types";

export type Slide = {
  id: string;
  theme: NewsTheme;
  tag: string;
  title: string;
  bannerUrl?: string | null;
  cover?: BackdropVariant;
  excerpt: string;
  meta: string;
  stats: { label: string; value: string }[];
  teams: string[];
  href: string;
};

const interval = 6500;

export function NewsSlider({ slides }: { slides: Slide[] }) {
  const { t } = useLocale();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [manualPause, setManualPause] = useState(false);
  const next = useCallback(
    () => setIndex((value) => (value + 1) % slides.length),
    [slides.length],
  );
  const slide = slides[index % slides.length];
  if (!slide) return null;
  const running = !reduced && !manualPause;
  return (
    <section
      className={`news-slider tone-${newsTone(slide.theme)}`}
      aria-roledescription="carousel"
      aria-label={t("news.title")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <article className="news-main" key={slide.id}>
        <NewsCover
          theme={slide.theme}
          teams={slide.teams}
          bannerUrl={slide.bannerUrl}
          cover={slide.cover}
        />
        <div className="news-main-shade" />
        <div className="news-main-copy">
          <div className="news-main-top">
            <span className="news-tag">{slide.tag}</span>
            <small>{slide.meta}</small>
          </div>
          <h2>
            <Link to={slide.href}>{slide.title}</Link>
          </h2>
          <p>{slide.excerpt}</p>
          <dl className="news-stats">
            {slide.stats.map((item) => (
              <div key={item.label}>
                <dd>{item.value}</dd>
                <dt>{item.label}</dt>
              </div>
            ))}
          </dl>
          <Link to={slide.href} className="news-read">
            {t("news.read")}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <button
          className="news-pause"
          onClick={() => setManualPause((value) => !value)}
          aria-pressed={manualPause}
          aria-label={t(manualPause ? "news.play" : "news.pause")}
        >
          {manualPause ? <Play size={16} /> : <Pause size={16} />}
        </button>
      </article>
      <ol className="news-thumbs" aria-label={t("news.thumbs")}>
        {slides.map((item, position) => {
          const active = position === index % slides.length;
          return (
            <li key={item.id}>
              <button
                className={`news-thumb tone-${newsTone(item.theme)}${active ? " is-active" : ""}`}
                onClick={() => setIndex(position)}
                aria-current={active}
              >
                <span className="news-thumb-cover">
                  <NewsCover
                    theme={item.theme}
                    teams={item.teams}
                    bannerUrl={item.bannerUrl}
                    cover={item.cover}
                    compact
                  />
                </span>
                <span className="news-thumb-copy">
                  <small>{item.tag}</small>
                  <strong>{item.title}</strong>
                </span>
                {active && running && (
                  <span
                    className="news-progress"
                    style={{
                      animationDuration: `${interval}ms`,
                      animationPlayState: hovered ? "paused" : "running",
                    }}
                    onAnimationEnd={next}
                  />
                )}
                {active && !running && (
                  <span className="news-progress is-static" />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
