import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function LivePill({ label }: { label: string }) {
  return (
    <span className="cgp-live-pill">
      <span className="cgp-live-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

export function StatusChip({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "accent" | "ok" | "warn" | "live";
  children: ReactNode;
}) {
  return <span className={`cgp-chip cgp-chip-${tone}`}>{children}</span>;
}

export function SectionEyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="cgp-eyebrow">
      <span className="cgp-eyebrow-line" aria-hidden="true" />
      {children}
    </p>
  );
}

export function SkeletonBlock({
  className = "",
  height = 16,
}: {
  className?: string;
  height?: number;
}) {
  return (
    <span
      className={`cgp-skeleton ${className}`}
      style={{ minHeight: height }}
      aria-hidden="true"
    />
  );
}

export function NewsSkeleton() {
  return (
    <div className="cgp-news-skeleton" aria-hidden="true">
      <SkeletonBlock className="cgp-news-skeleton-hero" height={280} />
      <div className="cgp-news-skeleton-side">
        <SkeletonBlock height={110} />
        <SkeletonBlock height={110} />
        <SkeletonBlock height={110} />
      </div>
    </div>
  );
}

export function FrameCard({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "article" | "section";
}) {
  return <Tag className={`cgp-frame ${className}`}>{children}</Tag>;
}

export function RailLink({
  to,
  index,
  title,
  hint,
  art,
}: {
  to: string;
  index: string;
  title: string;
  hint: string;
  art: string;
}) {
  return (
    <Link className="cgp-rail cgp-hover-lift" to={to}>
      <img src={art} alt="" width={240} height={240} decoding="async" loading="lazy" />
      <span className="cgp-rail-copy">
        <small>{index}</small>
        <strong>{title}</strong>
        <em>{hint}</em>
      </span>
    </Link>
  );
}
