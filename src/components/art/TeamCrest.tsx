import { useId } from "react";
import { hashString, pick } from "./hash";

const shields = [
  "M50 4 L92 16 V58 C92 88 70 108 50 116 C30 108 8 88 8 58 V16 Z",
  "M50 3 L93 26 V80 L50 117 L7 80 V26 Z",
  "M8 10 H92 V70 L50 116 L8 70 Z",
  "M50 4 C70 4 92 12 92 12 V60 C92 92 66 108 50 116 C34 108 8 92 8 60 V12 C8 12 30 4 50 4 Z",
] as const;

const hueShifts = [28, 150, 180, 210, 320] as const;

const patterns = [
  (accent: string) => (
    <g fill="none" stroke={accent} strokeWidth="9" strokeLinejoin="miter">
      <path d="M0 40 L50 68 L100 40" />
      <path d="M0 62 L50 90 L100 62" opacity="0.65" />
      <path d="M0 84 L50 112 L100 84" opacity="0.35" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="-10,86 -10,62 110,18 110,42" />
      <polygon points="-10,110 -10,98 110,54 110,66" opacity="0.55" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <rect x="50" y="0" width="60" height="130" />
      <rect x="50" y="0" width="8" height="130" fill="#fff" opacity="0.25" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="58,6 26,68 46,68 38,116 76,50 54,50" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="50,12 60,40 90,42 66,60 74,90 50,73 26,90 34,60 10,42 40,40" />
    </g>
  ),
  (accent: string) => (
    <g fill="none" stroke={accent} strokeWidth="5">
      <circle cx="50" cy="62" r="46" />
      <circle cx="50" cy="62" r="32" opacity="0.6" />
      <circle cx="50" cy="62" r="18" opacity="0.35" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="0,20 100,20 100,34 0,34" />
      <polygon points="0,44 100,44 100,52 0,52" opacity="0.6" />
      <polygon points="0,62 100,62 100,66 0,66" opacity="0.35" />
    </g>
  ),
  (accent: string) => (
    <g fill="none" stroke={accent} strokeWidth="7" strokeLinecap="square">
      <path d="M-5 30 L105 100" />
      <path d="M-5 10 L105 80" opacity="0.6" />
      <path d="M-5 50 L105 120" opacity="0.4" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="30,0 44,0 24,70 40,70 20,130 14,130 28,76 12,76" />
      <polygon
        points="74,0 88,0 68,70 84,70 64,130 58,130 72,76 56,76"
        opacity="0.7"
      />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="0,0 100,0 0,100" />
      <polygon points="0,112 100,28 100,40 0,124" opacity="0.4" />
    </g>
  ),
  (accent: string) => (
    <g fill="none" stroke={accent} strokeWidth="8">
      <path d="M0 0 L100 120" />
      <path d="M100 0 L0 120" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <path
        d="M50 14 L62 44 L94 44 L68 64 L78 96 L50 76 L22 96 L32 64 L6 44 L38 44 Z"
        opacity="0.28"
      />
      <path d="M0 78 L50 40 L100 78 V92 L50 54 L0 92 Z" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="50,6 78,34 50,62 22,34" />
      <polygon points="50,66 70,86 50,106 30,86" opacity="0.55" />
    </g>
  ),
  (accent: string) => (
    <g fill={accent}>
      <polygon points="0,0 44,0 44,130 0,130" opacity="0.85" />
      <polygon points="56,0 62,0 62,130 56,130" />
      <polygon points="68,0 72,0 72,130 68,130" opacity="0.6" />
    </g>
  ),
] as const;
export function crestTag(name: string) {
  const words = name
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

export function TeamCrest({
  name,
  tag,
  size = 64,
  title,
}: {
  name: string;
  tag?: string;
  size?: number;
  title?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const hash = hashString(name.toLowerCase());
  const hue = hash % 360;
  const accentHue = (hue + pick(hueShifts, hash, 3)) % 360;
  const shape = pick(shields, hash, 5);
  const pattern = pick(patterns, hash, 9);
  const border = (hash >>> 13) % 3;
  const label = (tag?.trim() || crestTag(name)).slice(0, 4).toUpperCase();
  const fontSize = label.length <= 2 ? 36 : label.length === 3 ? 29 : 23;
  const accent = `hsl(${accentHue} 92% 58%)`;
  return (
    <svg
      className="crest"
      width={size}
      height={size * 1.2}
      viewBox="0 0 100 120"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 70% 34%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 78% 11%)`} />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 35% 92%)`} />
          <stop offset="0.5" stopColor={`hsl(${hue} 35% 58%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 40% 30%)`} />
        </linearGradient>
        <linearGradient id={`${uid}-gloss`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-text`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor={`hsl(${hue} 40% 86%)`} />
          <stop offset="0.55" stopColor={`hsl(${hue} 30% 62%)`} />
          <stop offset="1" stopColor={`hsl(${hue} 45% 80%)`} />
        </linearGradient>
        <radialGradient id={`${uid}-glow`}>
          <stop offset="0" stopColor={accent} stopOpacity="0.55" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${uid}-clip`}>
          <path d={shape} />
        </clipPath>
      </defs>
      <path d={shape} fill="#000" opacity="0.45" transform="translate(0 4)" />
      <path d={shape} fill={`url(#${uid}-fill)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        {pattern(accent)}
        <rect width="100" height="120" fill="#000" opacity="0.18" />
        <rect y="0" width="100" height="56" fill={`url(#${uid}-gloss)`} />
        <path d="M0 120 L100 60 V120 Z" fill="#000" opacity="0.22" />
      </g>
      <path
        d={shape}
        fill="none"
        stroke={`url(#${uid}-rim)`}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {border === 0 && (
        <path
          d={shape}
          fill="none"
          stroke="#000"
          strokeOpacity="0.55"
          strokeWidth="1.2"
          transform="translate(50 60) scale(0.86) translate(-50 -60)"
        />
      )}
      {border === 1 && (
        <>
          <path
            d={shape}
            fill="none"
            stroke={`url(#${uid}-rim)`}
            strokeWidth="1.8"
            transform="translate(50 60) scale(0.84) translate(-50 -60)"
          />
          <path
            d={shape}
            fill="none"
            stroke="#000"
            strokeOpacity="0.5"
            strokeWidth="2"
            transform="translate(50 60) scale(0.9) translate(-50 -60)"
          />
        </>
      )}
      {border === 2 && (
        <path
          d={shape}
          fill="none"
          stroke={accent}
          strokeOpacity="0.8"
          strokeWidth="1.6"
          strokeDasharray="3 3"
          transform="translate(50 60) scale(0.87) translate(-50 -60)"
        />
      )}
      <g clipPath={`url(#${uid}-clip)`}>
        <ellipse cx="50" cy="62" rx="44" ry="22" fill={`url(#${uid}-glow)`} />
        <path
          d="M0 44 H100 L94 50 V76 L100 82 H0 L6 76 V50 Z"
          fill="#05080d"
          fillOpacity="0.62"
        />
        <path d="M0 44 H100" stroke={accent} strokeWidth="1.6" />
        <path d="M0 82 H100" stroke={accent} strokeWidth="1.6" />
        <path d="M0 45.5 H100" stroke="#fff" strokeOpacity="0.35" />
      </g>
      <text
        x="50"
        y="73.5"
        textAnchor="middle"
        fontFamily="Chakra Petch, Segoe UI, sans-serif"
        fontWeight="700"
        fontSize={fontSize}
        letterSpacing="1"
        fill="#000"
        fillOpacity="0.6"
      >
        {label}
      </text>
      <text
        x="50"
        y="71"
        textAnchor="middle"
        fontFamily="Chakra Petch, Segoe UI, sans-serif"
        fontWeight="700"
        fontSize={fontSize}
        letterSpacing="1"
        fill={`url(#${uid}-text)`}
        stroke="#05080d"
        strokeWidth="4.5"
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        {label}
      </text>
    </svg>
  );
}
