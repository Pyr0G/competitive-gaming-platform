import { hashString } from "../../components/art/hash";

export function ratingSeries(teamId: string, rating: number, points = 8) {
  const values = [rating];
  for (let step = 1; step < points; step++) {
    const delta = (hashString(`${teamId}:${step}`) % 61) - 30;
    values.unshift(values[0] - delta);
  }
  return values;
}

export function movement(teamId: string) {
  return (hashString(`${teamId}:move`) % 5) - 2;
}

export function sparklinePath(values: number[], width: number, height: number) {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const step = width / (values.length - 1);
  return values
    .map((value, index) => {
      const x = (index * step).toFixed(1);
      const y = (height - ((value - min) / span) * height).toFixed(1);
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join(" ");
}
