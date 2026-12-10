import { hashString, pick } from "../../components/art/hash";

export type ResultCardSide = { name: string; tag: string; score: number };

export type ResultCardData = {
  id: string;
  tournament: string;
  stage: string;
  date: string;
  badge: string;
  verified: boolean;
  teamA: ResultCardSide;
  teamB: ResultCardSide;
  maps: { map: string; scoreA: number; scoreB: number; winner: "a" | "b" }[];
  footer: string;
  note: string;
};

export const resultCardWidth = 1200;
export const resultCardHeight = 630;

const heading = '"Chakra Petch", "Segoe UI", sans-serif';
const body = '"Titillium Web", "Segoe UI", sans-serif';

const shields = [
  "M50 4 L92 16 V58 C92 88 70 108 50 116 C30 108 8 88 8 58 V16 Z",
  "M50 3 L93 26 V80 L50 117 L7 80 V26 Z",
  "M8 10 H92 V70 L50 116 L8 70 Z",
  "M50 4 C70 4 92 12 92 12 V60 C92 92 66 108 50 116 C34 108 8 92 8 60 V12 C8 12 30 4 50 4 Z",
] as const;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function teamHue(name: string) {
  return hashString(name.toLowerCase()) % 360;
}

function fit(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let value = text;
  while (value.length > 1 && context.measureText(`${value}…`).width > width)
    value = value.slice(0, -1);
  return `${value}…`;
}

function drawBackground(
  context: CanvasRenderingContext2D,
  data: ResultCardData,
) {
  const base = context.createLinearGradient(0, 0, 1200, 630);
  base.addColorStop(0, "#05090f");
  base.addColorStop(0.5, "#0b121b");
  base.addColorStop(1, "#070c13");
  context.fillStyle = base;
  context.fillRect(0, 0, 1200, 630);
  const sides: [number, string][] = [
    [150, data.teamA.name],
    [1050, data.teamB.name],
  ];
  for (const [x, name] of sides) {
    const glow = context.createRadialGradient(x, 300, 0, x, 300, 420);
    glow.addColorStop(0, `hsl(${teamHue(name)} 85% 50% / 0.32)`);
    glow.addColorStop(1, "transparent");
    context.fillStyle = glow;
    context.fillRect(0, 0, 1200, 630);
  }
  context.strokeStyle = "#ffffff0b";
  context.lineWidth = 1;
  for (let x = 0; x <= 1200; x += 40) {
    context.beginPath();
    context.moveTo(x + 0.5, 0);
    context.lineTo(x + 0.5, 630);
    context.stroke();
  }
  for (let y = 0; y <= 630; y += 40) {
    context.beginPath();
    context.moveTo(0, y + 0.5);
    context.lineTo(1200, y + 0.5);
    context.stroke();
  }
  context.save();
  context.globalAlpha = 0.05;
  context.fillStyle = "#ffffff";
  for (let x = -630; x < 1200; x += 26) {
    context.beginPath();
    context.moveTo(x, 630);
    context.lineTo(x + 630, 0);
    context.lineTo(x + 638, 0);
    context.lineTo(x + 8, 630);
    context.fill();
  }
  context.restore();
  const next = random(hashString(data.id));
  for (let index = 0; index < 2600; index++) {
    context.fillStyle = `rgba(255,255,255,${(next() * 0.07).toFixed(3)})`;
    context.fillRect(next() * 1200, next() * 630, 1.4, 1.4);
  }
  const vignette = context.createRadialGradient(600, 315, 220, 600, 315, 760);
  vignette.addColorStop(0, "transparent");
  vignette.addColorStop(1, "#000000b0");
  context.fillStyle = vignette;
  context.fillRect(0, 0, 1200, 630);
  const stripe = context.createLinearGradient(0, 0, 1200, 0);
  stripe.addColorStop(0, "#ff4655");
  stripe.addColorStop(1, "#ff7a3d");
  context.fillStyle = stripe;
  context.fillRect(0, 624, 1200, 6);
}

function drawCrest(
  context: CanvasRenderingContext2D,
  side: ResultCardSide,
  centerX: number,
  centerY: number,
  size: number,
) {
  const hash = hashString(side.name.toLowerCase());
  const hue = hash % 360;
  const accent = `hsl(${(hue + 150) % 360} 92% 58%)`;
  const shape = new Path2D(pick(shields, hash, 5));
  const scale = size / 100;
  context.save();
  context.translate(centerX - size / 2, centerY - (size * 1.2) / 2);
  context.scale(scale, scale);
  context.save();
  context.translate(0, 4);
  context.fillStyle = "#000000aa";
  context.fill(shape);
  context.restore();
  const fill = context.createLinearGradient(0, 0, 40, 120);
  fill.addColorStop(0, `hsl(${hue} 70% 34%)`);
  fill.addColorStop(1, `hsl(${hue} 78% 11%)`);
  context.fillStyle = fill;
  context.fill(shape);
  context.save();
  context.clip(shape);
  context.fillStyle = accent;
  const variant = (hash >>> 9) % 3;
  if (variant === 0) {
    context.beginPath();
    context.moveTo(-10, 86);
    context.lineTo(-10, 62);
    context.lineTo(110, 18);
    context.lineTo(110, 42);
    context.fill();
  } else if (variant === 1) {
    context.fillRect(50, 0, 60, 130);
  } else {
    context.lineWidth = 9;
    context.strokeStyle = accent;
    context.beginPath();
    context.moveTo(0, 40);
    context.lineTo(50, 68);
    context.lineTo(100, 40);
    context.stroke();
  }
  const gloss = context.createLinearGradient(0, 0, 0, 56);
  gloss.addColorStop(0, "#ffffff60");
  gloss.addColorStop(1, "#ffffff00");
  context.fillStyle = gloss;
  context.fillRect(0, 0, 100, 56);
  context.fillStyle = "#05080d9e";
  context.fillRect(0, 44, 100, 38);
  context.fillStyle = accent;
  context.fillRect(0, 44, 100, 1.6);
  context.fillRect(0, 81, 100, 1.6);
  context.restore();
  const rim = context.createLinearGradient(0, 0, 100, 120);
  rim.addColorStop(0, `hsl(${hue} 35% 92%)`);
  rim.addColorStop(0.5, `hsl(${hue} 35% 58%)`);
  rim.addColorStop(1, `hsl(${hue} 40% 30%)`);
  context.strokeStyle = rim;
  context.lineWidth = 5;
  context.lineJoin = "round";
  context.stroke(shape);
  const label = side.tag.slice(0, 4).toUpperCase();
  const fontSize = label.length <= 2 ? 36 : label.length === 3 ? 29 : 23;
  context.font = `700 ${fontSize}px ${heading}`;
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.lineWidth = 4.5;
  context.strokeStyle = "#05080d";
  context.strokeText(label, 50, 71);
  context.fillStyle = "#ffffff";
  context.fillText(label, 50, 71);
  context.restore();
}

function drawBadge(context: CanvasRenderingContext2D, data: ResultCardData) {
  const color = data.verified ? "#2ee59d" : "#ffb020";
  context.font = `700 20px ${heading}`;
  const text = data.badge.toUpperCase();
  const width = context.measureText(text).width + 78;
  const x = 1200 - 56 - width;
  context.save();
  context.beginPath();
  context.roundRect(x, 44, width, 48, 10);
  context.fillStyle = data.verified ? "#2ee59d1f" : "#ffb0201f";
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = color;
  context.stroke();
  context.translate(x + 20, 54);
  context.beginPath();
  context.moveTo(13, 0);
  context.lineTo(26, 5);
  context.lineTo(26, 14);
  context.bezierCurveTo(26, 22, 20, 27, 13, 30);
  context.bezierCurveTo(6, 27, 0, 22, 0, 14);
  context.lineTo(0, 5);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.beginPath();
  context.moveTo(7, 15);
  context.lineTo(11.5, 19.5);
  context.lineTo(19.5, 10);
  context.lineWidth = 3;
  context.strokeStyle = "#05090f";
  context.stroke();
  context.restore();
  context.fillStyle = color;
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(text, x + 58, 69);
}

function drawHeader(context: CanvasRenderingContext2D, data: ResultCardData) {
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#ff4655";
  context.fillRect(56, 48, 6, 58);
  context.font = `700 30px ${heading}`;
  context.fillStyle = "#f3efe6";
  context.fillText(fit(context, data.tournament.toUpperCase(), 640), 78, 76);
  context.font = `600 20px ${body}`;
  context.fillStyle = "#8fa0b0";
  context.fillText(fit(context, `${data.stage} · ${data.date}`, 640), 78, 104);
  drawBadge(context, data);
}

function drawScore(context: CanvasRenderingContext2D, data: ResultCardData) {
  const { teamA, teamB } = data;
  const aWins = teamA.score > teamB.score;
  const bWins = teamB.score > teamA.score;
  drawCrest(context, teamA, 160, 300, 170);
  drawCrest(context, teamB, 1040, 300, 170);
  context.textBaseline = "alphabetic";
  context.font = `700 30px ${heading}`;
  context.fillStyle = "#f3efe6";
  context.textAlign = "center";
  context.fillText(fit(context, teamA.name, 260), 160, 440);
  context.fillText(fit(context, teamB.name, 260), 1040, 440);
  context.font = `700 64px ${heading}`;
  context.textAlign = "right";
  context.fillStyle = aWins ? "#ffffff" : "#c4cfdb";
  context.fillText(teamA.tag.slice(0, 5).toUpperCase(), 418, 330);
  context.textAlign = "left";
  context.fillStyle = bWins ? "#ffffff" : "#c4cfdb";
  context.fillText(teamB.tag.slice(0, 5).toUpperCase(), 782, 330);
  context.font = `700 150px ${heading}`;
  context.textAlign = "center";
  context.save();
  context.shadowColor = "#ff465599";
  context.shadowBlur = 36;
  context.fillStyle = aWins ? "#ffffff" : "#8191a2";
  context.fillText(String(teamA.score), 520, 355);
  context.fillStyle = bWins ? "#ffffff" : "#8191a2";
  context.fillText(String(teamB.score), 680, 355);
  context.restore();
  context.fillStyle = "#ff4655";
  context.fillRect(594, 268, 12, 12);
  context.fillRect(594, 308, 12, 12);
}

function drawMaps(context: CanvasRenderingContext2D, data: ResultCardData) {
  const maps = data.maps.slice(0, 5);
  if (!maps.length) return;
  const width = 196;
  const gap = 14;
  const total = maps.length * width + (maps.length - 1) * gap;
  let x = 600 - total / 2;
  for (const map of maps) {
    context.beginPath();
    context.roundRect(x, 478, width, 82, 10);
    context.fillStyle = "#0b121bd9";
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = "#ffffff26";
    context.stroke();
    context.fillStyle = map.winner === "a" ? "#ff4655" : "#35d6ff";
    context.fillRect(x, 478, width, 4);
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.font = `600 17px ${body}`;
    context.fillStyle = "#8fa0b0";
    context.fillText(
      fit(context, map.map.toUpperCase(), width - 20),
      x + width / 2,
      508,
    );
    context.font = `700 32px ${heading}`;
    context.fillStyle = map.winner === "a" ? "#ffffff" : "#8191a2";
    context.textAlign = "right";
    context.fillText(String(map.scoreA), x + width / 2 - 14, 546);
    context.fillStyle = "#8191a2";
    context.textAlign = "center";
    context.fillText(":", x + width / 2, 544);
    context.fillStyle = map.winner === "b" ? "#ffffff" : "#8191a2";
    context.textAlign = "left";
    context.fillText(String(map.scoreB), x + width / 2 + 14, 546);
    x += width + gap;
  }
}

function drawFooter(context: CanvasRenderingContext2D, data: ResultCardData) {
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  context.font = `700 22px ${heading}`;
  context.fillStyle = "#ff4655";
  context.fillText("CGP", 56, 600);
  context.font = `600 17px ${body}`;
  context.fillStyle = "#8fa0b0";
  context.fillText(fit(context, data.note, 420), 112, 599);
  context.textAlign = "right";
  context.fillText(fit(context, data.footer, 560), 1144, 599);
}

export async function renderResultCard(
  canvas: HTMLCanvasElement,
  data: ResultCardData,
) {
  await Promise.all([
    document.fonts.load(`700 64px ${heading}`),
    document.fonts.load(`600 20px ${body}`),
  ]).catch(() => undefined);
  canvas.width = resultCardWidth;
  canvas.height = resultCardHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  drawBackground(context, data);
  drawHeader(context, data);
  drawScore(context, data);
  drawMaps(context, data);
  drawFooter(context, data);
}

export function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("blob"))),
      "image/png",
    ),
  );
}
