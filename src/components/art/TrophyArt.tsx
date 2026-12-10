import { useId } from "react";

const metals = {
  gold: { light: "#fff3b0", mid: "#ffc800", dark: "#9a6200", glow: "#ffc800" },
  silver: {
    light: "#ffffff",
    mid: "#b6c3d0",
    dark: "#4a5a6c",
    glow: "#c9d3dc",
  },
  bronze: {
    light: "#f7c9a0",
    mid: "#cd8444",
    dark: "#64310f",
    glow: "#d08a52",
  },
} as const;

export type TrophyMetal = keyof typeof metals;

export function TrophyArt({
  metal = "gold",
  size = 160,
  glow = true,
}: {
  metal?: TrophyMetal;
  size?: number;
  glow?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const palette = metals[metal];
  return (
    <svg
      className={`trophy-art${glow ? " has-glow" : ""}`}
      width={size}
      height={size * 1.2}
      viewBox="0 0 200 240"
      aria-hidden="true"
      focusable="false"
      style={{ ["--trophy-glow" as string]: palette.glow }}
    >
      <defs>
        <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={palette.dark} />
          <stop offset="0.3" stopColor={palette.light} />
          <stop offset="0.55" stopColor={palette.mid} />
          <stop offset="1" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-vertical`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={palette.light} />
          <stop offset="0.5" stopColor={palette.mid} />
          <stop offset="1" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-base`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a3a4e" />
          <stop offset="1" stopColor="#0a1018" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="226" rx="70" ry="8" fill="#000" opacity="0.5" />
      <g
        fill="none"
        stroke={`url(#${uid}-vertical)`}
        strokeWidth="9"
        strokeLinecap="round"
      >
        <path d="M46 52 C14 52 12 104 62 116" />
        <path d="M154 52 C186 52 188 104 138 116" />
      </g>
      <path
        d="M44 36 H156 V78 C156 122 128 142 100 146 C72 142 44 122 44 78 Z"
        fill={`url(#${uid}-body)`}
      />
      <path
        d="M44 36 H156"
        stroke={palette.light}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M58 44 V78 C58 112 76 128 92 134"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <polygon
        points="100,58 108,78 130,80 113,94 118,116 100,104 82,116 87,94 70,80 92,78"
        fill="#fff"
        opacity="0.92"
      />
      <polygon
        points="100,58 108,78 130,80 113,94 118,116 100,104 82,116 87,94 70,80 92,78"
        fill="none"
        stroke={palette.dark}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="90" y="146" width="20" height="30" fill={`url(#${uid}-body)`} />
      <path d="M76 176 H124 L130 188 H70 Z" fill={`url(#${uid}-vertical)`} />
      <path d="M52 188 H148 L158 218 H42 Z" fill={`url(#${uid}-base)`} />
      <path
        d="M52 188 H148"
        stroke={palette.mid}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect
        x="82"
        y="198"
        width="36"
        height="9"
        rx="2"
        fill={palette.mid}
        opacity="0.85"
      />
      <g fill="#fff">
        <path
          d="M30 20 L33 28 L41 31 L33 34 L30 42 L27 34 L19 31 L27 28 Z"
          opacity="0.9"
        />
        <path
          d="M170 150 L172 156 L178 158 L172 160 L170 166 L168 160 L162 158 L168 156 Z"
          opacity="0.7"
        />
        <path
          d="M164 14 L166 19 L171 21 L166 23 L164 28 L162 23 L157 21 L162 19 Z"
          opacity="0.8"
        />
      </g>
    </svg>
  );
}
