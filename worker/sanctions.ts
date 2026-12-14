import type { sanctionHours } from "../shared/moderation";

export function sanctionExpiry(
  timestamp: string,
  durationHours?: (typeof sanctionHours)[number],
) {
  return durationHours === undefined
    ? null
    : new Date(Date.parse(timestamp) + durationHours * 3_600_000).toISOString();
}
