import { useId } from "react";

export type BackdropVariant = "tactical" | "hex" | "arena" | "radar";
export type BackdropTone = "red" | "cyan" | "violet" | "gold" | "green";

const hexagon = (cx: number, cy: number) =>
  `M${cx} ${cy - 30} L${cx + 26} ${cy - 15} L${cx + 26} ${cy + 15} L${cx} ${cy + 30} L${cx - 26} ${cy + 15} L${cx - 26} ${cy - 15} Z`;

function Tactical({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <pattern
          id={`${uid}-grid`}
          width="40"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M40 0 H0 V40"
            fill="none"
            stroke="#fff"
            strokeOpacity="0.07"
          />
        </pattern>
        <pattern
          id={`${uid}-hatch`}
          width="12"
          height="12"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="12"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="3"
          />
        </pattern>
        <radialGradient id={`${uid}-glow`} cx="0.82" cy="0.1" r="0.8">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.38" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-fade`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id={`${uid}-mask`}>
          <rect width="1200" height="400" fill={`url(#${uid}-fade)`} />
        </mask>
      </defs>
      <rect width="1200" height="400" fill={`url(#${uid}-glow)`} />
      <rect width="1200" height="400" fill={`url(#${uid}-grid)`} />
      <g mask={`url(#${uid}-mask)`}>
        <rect
          x="760"
          y="0"
          width="440"
          height="400"
          fill={`url(#${uid}-hatch)`}
        />
        <g
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.55"
          strokeWidth="1.5"
        >
          <circle cx="980" cy="200" r="150" />
          <circle cx="980" cy="200" r="100" strokeDasharray="4 8" />
          <circle cx="980" cy="200" r="48" />
          <path d="M980 20 V380 M800 200 H1160" />
        </g>
        <g fill="currentColor">
          <circle cx="980" cy="200" r="4" />
          <rect x="1038" y="132" width="8" height="8" />
          <rect x="902" y="262" width="8" height="8" />
        </g>
      </g>
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="square"
      >
        <path d="M24 56 V24 H56" />
        <path d="M1176 56 V24 H1144" />
        <path d="M24 344 V376 H56" />
        <path d="M1176 344 V376 H1144" />
      </g>
    </>
  );
}

function Hex({ uid }: { uid: string }) {
  return (
    <>
      <defs>
        <pattern
          id={`${uid}-hex`}
          width="52"
          height="90"
          patternUnits="userSpaceOnUse"
        >
          <path
            d={`${hexagon(26, 30)} ${hexagon(0, 75)} ${hexagon(52, 75)}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.38"
            strokeWidth="1.2"
          />
        </pattern>
        <radialGradient id={`${uid}-fade`} cx="0.75" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${uid}-mask`}>
          <rect width="1200" height="400" fill={`url(#${uid}-fade)`} />
        </mask>
        <radialGradient id={`${uid}-glow`} cx="0.75" cy="0.3" r="0.6">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="400" fill={`url(#${uid}-glow)`} />
      <rect
        width="1200"
        height="400"
        fill={`url(#${uid}-hex)`}
        mask={`url(#${uid}-mask)`}
      />
      <g fill="currentColor">
        <path d={hexagon(900, 140)} opacity="0.22" />
        <path d={hexagon(952, 170)} opacity="0.12" />
        <path d={hexagon(848, 170)} opacity="0.16" />
        <path d={hexagon(900, 200)} opacity="0.3" />
      </g>
    </>
  );
}

function Arena({ uid }: { uid: string }) {
  const rays = [0.14, 0.32, 0.5, 0.68, 0.86];
  const floor = Array.from({ length: 13 }, (_, index) => index);
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.5" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.5" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-halo`} cx="0.5" cy="0.72" r="0.55">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.45" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="400" fill={`url(#${uid}-halo)`} />
      {rays.map((position, index) => {
        const x = position * 1200;
        return (
          <polygon
            key={position}
            points={`${x - 6},0 ${x + 6},0 ${x + (index - 2) * 120 + 70},290 ${x + (index - 2) * 120 - 70},290`}
            fill={`url(#${uid}-beam)`}
            opacity={0.55}
          />
        );
      })}
      <line
        x1="0"
        y1="290"
        x2="1200"
        y2="290"
        stroke="currentColor"
        strokeOpacity="0.9"
        strokeWidth="1.5"
      />
      <g stroke="currentColor" strokeOpacity="0.5" strokeWidth="1">
        {floor.map((index) => {
          const x = 600 + (index - 6) * 200;
          return (
            <line
              key={index}
              x1={600 + (index - 6) * 24}
              y1="290"
              x2={x}
              y2="400"
            />
          );
        })}
        {[304, 322, 346, 378].map((y) => (
          <line key={y} x1="0" y1={y} x2="1200" y2={y} />
        ))}
      </g>
      <rect
        y="290"
        width="1200"
        height="110"
        fill={`url(#${uid}-floor)`}
        opacity="0.25"
      />
    </>
  );
}

function Radar({ uid }: { uid: string }) {
  const ticks = Array.from({ length: 36 }, (_, index) => index * 10);
  return (
    <>
      <defs>
        <radialGradient id={`${uid}-glow`} cx="0.8" cy="0.5" r="0.55">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-sweep`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="currentColor" stopOpacity="0" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.5" />
        </linearGradient>
      </defs>
      <rect width="1200" height="400" fill={`url(#${uid}-glow)`} />
      <g transform="translate(960 200)" fill="none" stroke="currentColor">
        {[60, 110, 160, 210].map((radius, index) => (
          <circle
            key={radius}
            r={radius}
            strokeOpacity={0.55 - index * 0.1}
            strokeWidth="1.4"
          />
        ))}
        <path d="M-210 0 H210 M0 -210 V210" strokeOpacity="0.35" />
        <g className="radar-sweep">
          <path
            d="M0 0 L210 0 A210 210 0 0 0 148 -148 Z"
            fill={`url(#${uid}-sweep)`}
            stroke="none"
          />
          <path d="M0 0 H210" strokeOpacity="0.9" strokeWidth="2" />
        </g>
        <g strokeOpacity="0.5">
          {ticks.map((angle) => (
            <line
              key={angle}
              x1="210"
              y1="0"
              x2={angle % 30 === 0 ? 196 : 202}
              y2="0"
              transform={`rotate(${angle})`}
            />
          ))}
        </g>
        <g fill="currentColor" stroke="none">
          <circle cx="70" cy="-60" r="5" />
          <circle cx="-110" cy="40" r="4" opacity="0.7" />
          <circle cx="30" cy="120" r="3.5" opacity="0.5" />
        </g>
      </g>
    </>
  );
}

const variants = { tactical: Tactical, hex: Hex, arena: Arena, radar: Radar };

export function ArtBackdrop({
  variant = "tactical",
  tone = "red",
}: {
  variant?: BackdropVariant;
  tone?: BackdropTone;
}) {
  const uid = useId().replace(/:/g, "");
  const Variant = variants[variant];
  return (
    <svg
      className={`art-backdrop art-backdrop-${variant} art-tone-${tone}`}
      viewBox="0 0 1200 400"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <Variant uid={uid} />
    </svg>
  );
}
