import type { ReactNode } from "react";
import { SectionEyebrow } from "./primitives";

export function PageBanner({
  eyebrow,
  title,
  description,
  actions,
  art,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
  art?: string;
}) {
  return (
    <section className={`cgp-page-banner${art ? " has-art" : ""}`}>
      {art ? <img className="cgp-page-banner-art" src={art} alt="" /> : null}
      <div className="cgp-page-banner-shade" />
      <div className="cgp-page-banner-copy">
        <SectionEyebrow>{eyebrow}</SectionEyebrow>
        <h1>{title}</h1>
        <p>{description}</p>
        {actions ? <div className="button-row">{actions}</div> : null}
      </div>
    </section>
  );
}
