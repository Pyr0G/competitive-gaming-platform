import { useId } from "react";

export const rankTiers = [
  "bronze",
  "silver",
  "gold",
  "platinum",
  "diamond",
  "champion",
] as const;

export type RankTier = (typeof rankTiers)[number];

const palettes: Record<
  RankTier,
  { light: string; mid: string; dark: string; glow: string }
> = {
  bronze: {
    light: "#f2b988",
    mid: "#c07a43",
    dark: "#5e3216",
    glow: "#d08a52",
  },
  silver: {
    light: "#f3f7fb",
    mid: "#a9b7c5",
    dark: "#46566a",
    glow: "#c9d3dc",
  },
  gold: { light: "#fff1a8", mid: "#ffc800", dark: "#8a5a00", glow: "#ffc800" },
  platinum: {
    light: "#d9fbff",
    mid: "#57d4e6",
    dark: "#115a6a",
    glow: "#35d6ff",
  },
  diamond: {
    light: "#e3e9ff",
    mid: "#7a8cff",
    dark: "#27307f",
    glow: "#6f7dff",
  },
  champion: {
    light: "#ffd9dd",
    mid: "#ff4655",
    dark: "#6e0f1b",
    glow: "#ff4655",
  },
};

const hexagon = "M50 3 L91 26 V74 L50 97 L9 74 V26 Z";
const innerHexagon = "M50 13 L82 31 V69 L50 87 L18 69 V31 Z";

function Glyph({ tier, light }: { tier: RankTier; light: string }) {
  switch (tier) {
    case "bronze":
      return <path d="M30 56 L50 40 L70 56 V66 L50 52 L30 66 Z" fill={light} />;
    case "silver":
      return (
        <g fill={light}>
          <path d="M30 46 L50 32 L70 46 V55 L50 41 L30 55 Z" />
          <path d="M30 62 L50 48 L70 62 V71 L50 57 L30 71 Z" />
        </g>
      );
    case "gold":
      return (
        <g fill={light}>
          <path d="M30 38 L50 25 L70 38 V46 L50 33 L30 46 Z" />
          <path d="M30 52 L50 39 L70 52 V60 L50 47 L30 60 Z" />
          <path d="M30 66 L50 53 L70 66 V74 L50 61 L30 74 Z" />
        </g>
      );
    case "platinum":
      return (
        <g fill={light}>
          <circle cx="50" cy="28" r="4.5" />
          <path d="M30 42 L50 29 L70 42 V50 L50 37 L30 50 Z" />
          <path d="M30 56 L50 43 L70 56 V64 L50 51 L30 64 Z" />
          <path d="M30 70 L50 57 L70 70 V78 L50 65 L30 78 Z" />
        </g>
      );
    case "diamond":
      return (
        <g>
          <polygon points="50,28 72,46 50,74 28,46" fill={light} />
          <polygon
            points="50,28 61,46 50,74 39,46"
            fill="#fff"
            opacity="0.55"
          />
          <polyline
            points="28,46 72,46"
            stroke="#000"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            fill="none"
          />
        </g>
      );
    case "champion":
      return (
        <g fill={light}>
          <path d="M26 66 L30 34 L42 48 L50 28 L58 48 L70 34 L74 66 Z" />
          <rect x="26" y="69" width="48" height="6" rx="1.5" />
        </g>
      );
  }
}

export function RankBadge({
  tier,
  size = 56,
  title,
}: {
  tier: RankTier;
  size?: number;
  title?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const palette = palettes[tier];
  return (
    <svg
      className={`rank-badge rank-badge-${tier}`}
      width={size}
      height={size * 1.04}
      viewBox="0 0 100 104"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      style={{ ["--rank-glow" as string]: palette.glow }}
    >
      <defs>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={palette.light} />
          <stop offset="0.5" stopColor={palette.mid} />
          <stop offset="1" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-core`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.dark} stopOpacity="0.55" />
          <stop offset="1" stopColor="#05090f" />
        </linearGradient>
        <radialGradient id={`${uid}-halo`} cx="0.5" cy="0.35" r="0.7">
          <stop offset="0" stopColor={palette.mid} stopOpacity="0.55" />
          <stop offset="1" stopColor={palette.mid} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={hexagon} fill="#000" opacity="0.4" transform="translate(0 4)" />
      <path d={hexagon} fill={`url(#${uid}-rim)`} />
      <path d={innerHexagon} fill={`url(#${uid}-core)`} />
      <path d={innerHexagon} fill={`url(#${uid}-halo)`} />
      <path
        d={innerHexagon}
        fill="none"
        stroke={palette.light}
        strokeOpacity="0.55"
        strokeWidth="1.4"
      />
      <Glyph tier={tier} light={palette.light} />
      <path
        d="M9 26 L50 3 L91 26"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="1.6"
      />
    </svg>
  );
}
