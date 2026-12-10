import { useId, type ReactNode } from "react";

export type IconTone = "red" | "cyan" | "violet" | "gold" | "green" | "amber";

const tones: Record<IconTone, { light: string; mid: string; dark: string }> = {
  red: { light: "#ffb3ba", mid: "#ff4655", dark: "#9d1626" },
  cyan: { light: "#c2f5ff", mid: "#35d6ff", dark: "#0a5f80" },
  violet: { light: "#d6cbff", mid: "#8b6cff", dark: "#40258f" },
  gold: { light: "#fff3b0", mid: "#ffc800", dark: "#8a5a00" },
  green: { light: "#bdfbe0", mid: "#2ee59d", dark: "#0a6a47" },
  amber: { light: "#ffe0a8", mid: "#ffb020", dark: "#8a4d00" },
};

export const iconNames = [
  "trophy",
  "teams",
  "recruit",
  "ranking",
  "news",
  "live",
  "alert",
  "bolt",
  "calendar",
  "prize",
  "slots",
  "crown",
] as const;

export type IconName = (typeof iconNames)[number];

type Paint = { primary: string; accent: string; line: string };

const glyphs: Record<IconName, (paint: Paint) => ReactNode> = {
  trophy: ({ primary, accent }) => (
    <>
      <path
        d="M16 11 H32 V22 C32 27 28.5 30 24 30 C19.5 30 16 27 16 22 Z"
        fill={primary}
      />
      <path
        d="M16 14 H11 C11 20 13 22.5 16.5 23 M32 14 H37 C37 20 35 22.5 31.5 23"
        fill="none"
        stroke={accent}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <rect x="22" y="30" width="4" height="5" fill={accent} />
      <path d="M16.5 35 H31.5 L33 38.5 H15 Z" fill={primary} />
      <polygon
        points="24,14.5 25.9,18.6 30.2,19 27,21.9 27.9,26.2 24,24 20.1,26.2 21,21.9 17.8,19 22.1,18.6"
        fill={accent}
      />
    </>
  ),
  teams: ({ primary, accent }) => (
    <>
      <path
        d="M24 8.5 L36 13 V23 C36 30.5 30.5 34.5 24 39 C17.5 34.5 12 30.5 12 23 V13 Z"
        fill={primary}
      />
      <circle cx="24" cy="19" r="3.6" fill={accent} />
      <path
        d="M17.5 31 C17.5 25 30.5 25 30.5 31 C28.5 33 26.5 34.2 24 36 C21.5 34.2 19.5 33 17.5 31 Z"
        fill={accent}
      />
      <path
        d="M12 13 L24 8.5 L36 13"
        fill="none"
        stroke={accent}
        strokeWidth="1.6"
        opacity="0.7"
      />
    </>
  ),
  recruit: ({ primary, accent }) => (
    <>
      <circle
        cx="22"
        cy="22"
        r="11"
        fill="none"
        stroke={primary}
        strokeWidth="3"
      />
      <circle
        cx="22"
        cy="22"
        r="5"
        fill="none"
        stroke={accent}
        strokeWidth="2"
      />
      <circle cx="22" cy="22" r="1.8" fill={accent} />
      <path
        d="M22 7 V13 M22 31 V37 M7 22 H13 M31 22 H37"
        stroke={accent}
        strokeWidth="2.4"
        strokeLinecap="square"
      />
      <circle cx="34" cy="34" r="6.5" fill={primary} />
      <path
        d="M34 30.5 V37.5 M30.5 34 H37.5"
        stroke="#05090f"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </>
  ),
  ranking: ({ primary, accent }) => (
    <>
      <path d="M10 37 V26 H18 V37 Z" fill={primary} opacity="0.75" />
      <path d="M19 37 V17 H29 V37 Z" fill={primary} />
      <path d="M30 37 V23 H38 V37 Z" fill={primary} opacity="0.55" />
      <polygon
        points="24,6.5 25.7,10.2 29.7,10.6 26.7,13.3 27.6,17.2 24,15.1 20.4,17.2 21.3,13.3 18.3,10.6 22.3,10.2"
        fill={accent}
      />
      <path
        d="M8 38.5 H40"
        stroke={accent}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M22.5 21 H25.5 V33 H24.4 V23 H22.5 Z"
        fill="#05090f"
        opacity="0.55"
      />
    </>
  ),
  news: ({ primary, accent }) => (
    <>
      <path d="M11 11 H31 V35 H13 C11.9 35 11 34.1 11 33 Z" fill={primary} />
      <path
        d="M31 17 H37 V33 C37 34.1 36.1 35 35 35 H31"
        fill="none"
        stroke={accent}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <rect x="15" y="15" width="12" height="7" rx="1" fill={accent} />
      <path
        d="M15 26 H27 M15 30 H23"
        stroke={accent}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </>
  ),
  live: ({ primary, accent }) => (
    <>
      <circle cx="24" cy="24" r="4.5" fill={primary} />
      <path
        d="M16.5 16.5 A10.6 10.6 0 0 0 16.5 31.5 M31.5 16.5 A10.6 10.6 0 0 1 31.5 31.5"
        fill="none"
        stroke={accent}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M11 11 A19 19 0 0 0 11 37 M37 11 A19 19 0 0 1 37 37"
        fill="none"
        stroke={primary}
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.7"
      />
    </>
  ),
  alert: ({ primary, accent }) => (
    <>
      <path
        d="M24 8.5 L36 13 V23 C36 30.5 30.5 34.5 24 39 C17.5 34.5 12 30.5 12 23 V13 Z"
        fill={primary}
      />
      <path
        d="M24 16 V26"
        stroke={accent}
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <circle cx="24" cy="31" r="2" fill={accent} />
    </>
  ),
  bolt: ({ primary, accent }) => (
    <>
      <polygon points="27,7 14,26 22,26 19,41 34,20 25.5,20" fill={primary} />
      <polygon
        points="27,7 22,18 25.5,20 22,26 19,41 14,26 22,26"
        fill={accent}
        opacity="0.35"
      />
    </>
  ),
  calendar: ({ primary, accent }) => (
    <>
      <rect
        x="10"
        y="12"
        width="28"
        height="26"
        rx="3"
        fill={primary}
        opacity="0.35"
      />
      <path
        d="M10 15 C10 13.3 11.3 12 13 12 H35 C36.7 12 38 13.3 38 15 V20 H10 Z"
        fill={primary}
      />
      <path
        d="M17 8 V15 M31 8 V15"
        stroke={accent}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <g fill={accent}>
        <rect x="15" y="25" width="4" height="4" />
        <rect x="22" y="25" width="4" height="4" />
        <rect x="29" y="25" width="4" height="4" opacity="0.5" />
        <rect x="15" y="31" width="4" height="4" opacity="0.5" />
        <rect x="22" y="31" width="4" height="4" opacity="0.5" />
      </g>
    </>
  ),
  prize: ({ primary, accent }) => (
    <>
      <circle cx="24" cy="24" r="14" fill={primary} />
      <circle
        cx="24"
        cy="24"
        r="10"
        fill="none"
        stroke={accent}
        strokeWidth="1.8"
        strokeDasharray="2.5 2"
      />
      <polygon
        points="24,16 26.1,21.2 31.6,21.6 27.4,25.1 28.8,30.4 24,27.4 19.2,30.4 20.6,25.1 16.4,21.6 21.9,21.2"
        fill={accent}
      />
    </>
  ),
  slots: ({ primary, accent }) => (
    <>
      <rect x="10" y="10" width="12" height="12" rx="2" fill={primary} />
      <rect x="26" y="10" width="12" height="12" rx="2" fill={primary} />
      <rect x="10" y="26" width="12" height="12" rx="2" fill={primary} />
      <rect
        x="26"
        y="26"
        width="12"
        height="12"
        rx="2"
        fill="none"
        stroke={accent}
        strokeWidth="2.2"
        strokeDasharray="3 2.4"
      />
    </>
  ),
  crown: ({ primary, accent }) => (
    <>
      <path
        d="M9 34 L11.5 16 L19 24 L24 12 L29 24 L36.5 16 L39 34 Z"
        fill={primary}
      />
      <rect x="9" y="36" width="30" height="4" rx="1" fill={accent} />
      <circle cx="24" cy="12" r="2.2" fill={accent} />
      <circle cx="11.5" cy="16" r="2" fill={accent} />
      <circle cx="36.5" cy="16" r="2" fill={accent} />
    </>
  ),
};

export function EsportsIcon({
  name,
  tone = "red",
  size = 44,
  plate = true,
}: {
  name: IconName;
  tone?: IconTone;
  size?: number;
  plate?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const palette = tones[tone];
  const paint: Paint = {
    primary: `url(#${uid}-p)`,
    accent: `url(#${uid}-a)`,
    line: palette.mid,
  };
  return (
    <svg
      className="esports-icon"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      style={{ ["--icon-glow" as string]: palette.mid }}
    >
      <defs>
        <linearGradient id={`${uid}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={palette.light} />
          <stop offset="0.45" stopColor={palette.mid} />
          <stop offset="1" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-a`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor={palette.light} />
        </linearGradient>
      </defs>
      {plate && (
        <>
          <path
            d="M6 2 H38 L46 10 V42 C46 44.2 44.2 46 42 46 H10 L2 38 V6 C2 3.8 3.8 2 6 2 Z"
            fill={palette.dark}
            fillOpacity="0.22"
            stroke={palette.mid}
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          <path d="M38 2 L46 10 H38 Z" fill={palette.mid} fillOpacity="0.55" />
        </>
      )}
      {glyphs[name](paint)}
    </svg>
  );
}
