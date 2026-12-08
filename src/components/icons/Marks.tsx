import type { SVGProps } from "react";

type MarkProps = SVGProps<SVGSVGElement> & { title?: string };

function base(props: MarkProps) {
  const { title, ...rest } = props;
  return { title, rest };
}

export function TrophyMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <path
        d="M12 8h24v6c0 7.2-5.2 12-12 12S12 21.2 12 14V8Z"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path d="M12 12H7c0 5 2.5 8 7 9" stroke="currentColor" strokeWidth="2.2" />
      <path d="M36 12h5c0 5-2.5 8-7 9" stroke="currentColor" strokeWidth="2.2" />
      <path d="M24 26v6" stroke="currentColor" strokeWidth="2.2" />
      <path d="M16 38h16v2H16v-2Z" fill="currentColor" />
      <path d="M18 34h12l-1 4H19l-1-4Z" stroke="currentColor" strokeWidth="2.2" />
      <path d="M8 40h32" stroke="#ff4655" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function RankMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <path d="M8 36V20l8 6 8-14 8 10 8-8v22H8Z" stroke="currentColor" strokeWidth="2.2" />
      <path d="M8 36h32" stroke="#ff4655" strokeWidth="2.4" />
      <circle cx="24" cy="12" r="2.5" fill="#ffc800" />
    </svg>
  );
}

export function TeamStatusMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <circle cx="24" cy="24" r="14" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="24" cy="24" r="7" stroke="#ff4655" strokeWidth="2.2" />
      <path d="M24 6v4M24 38v4M6 24h4M38 24h4" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function ShieldAlertMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <path
        d="M24 6 38 12v12c0 10-6.5 16.5-14 18-7.5-1.5-14-8-14-18V12L24 6Z"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path d="M24 16v12" stroke="#ff4655" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="24" cy="34" r="2" fill="#ff4655" />
    </svg>
  );
}

export function BroadcastMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <rect x="8" y="12" width="32" height="22" rx="3" stroke="currentColor" strokeWidth="2.2" />
      <path d="M18 40h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M14 18h8M14 23h14M14 28h10" stroke="#ff4655" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function CrosshairMark(props: MarkProps) {
  const { title, rest } = base(props);
  return (
    <svg viewBox="0 0 48 48" fill="none" aria-hidden={title ? undefined : true} {...rest}>
      {title ? <title>{title}</title> : null}
      <circle cx="24" cy="24" r="12" stroke="currentColor" strokeWidth="2.2" />
      <path d="M24 8v6M24 34v6M8 24h6M34 24h6" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="24" cy="24" r="3" fill="#ff4655" />
    </svg>
  );
}
