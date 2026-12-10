import type { ReactNode } from "react";
import {
  ArtBackdrop,
  type BackdropTone,
  type BackdropVariant,
} from "../art/ArtBackdrop";
import { EsportsIcon, type IconName } from "../art/EsportsIcon";

export function PageBanner({
  eyebrow,
  title,
  description,
  icon,
  tone = "red",
  backdrop = "tactical",
  stats = [],
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  icon: IconName;
  tone?: BackdropTone;
  backdrop?: BackdropVariant;
  stats?: { label: string; value: string }[];
  actions?: ReactNode;
}) {
  return (
    <section className={`page-banner page-banner-${tone}`}>
      <ArtBackdrop variant={backdrop} tone={tone} />
      <div className="page-banner-main">
        <EsportsIcon name={icon} tone={tone} size={64} />
        <div className="page-banner-copy">
          <span className="page-banner-eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
          {actions && <div className="page-banner-actions">{actions}</div>}
        </div>
      </div>
      {stats.length > 0 && (
        <dl className="page-banner-stats">
          {stats.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
