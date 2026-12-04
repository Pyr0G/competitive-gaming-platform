import type { Context } from "hono";
import type { FaceitProfile, OwnFaceitProfile } from "../shared/contracts";
import { activeSessionSql, newId, now } from "./core";
import type { AppEnv } from "./core";
import { fetchPlayerDetails } from "./faceit-provider";

const day = 24 * 60 * 60 * 1000;
const retryInterval = 5 * 60 * 1000;
const activePlayer =
  "EXISTS (SELECT 1 FROM users WHERE users.id = faceit_links.user_id AND banned_at IS NULL)";

interface LinkRow {
  id: string;
  player_id: string;
  nickname: string | null;
  level: number | null;
  checked_at: string | null;
  refresh_failed: number;
  retry_after: string | null;
}

function isExpired(row: LinkRow) {
  return !row.checked_at || Date.parse(row.checked_at) <= Date.now() - day;
}

function profile(row: LinkRow): FaceitProfile {
  let status: FaceitProfile["status"] = "current";
  if (!row.checked_at) status = "unavailable";
  else if (row.refresh_failed || isExpired(row)) status = "stale";
  return {
    nickname: row.nickname,
    level: row.level,
    checkedAt: row.checked_at,
    status,
  };
}

function ownProfile(row: LinkRow | null): OwnFaceitProfile | null {
  return row && { ...profile(row), linkId: row.id };
}

function loadLink(c: Context<AppEnv>, userId: string) {
  return c.env.DB.prepare(
    `SELECT id, player_id, nickname, level, checked_at, refresh_failed, retry_after
     FROM faceit_links WHERE user_id = ? AND unlinked_at IS NULL AND ${activePlayer}`,
  )
    .bind(userId)
    .first<LinkRow>();
}

async function refresh(c: Context<AppEnv>, userId: string, manual: boolean) {
  const row = await loadLink(c, userId);
  if (!row || (!manual && !isExpired(row) && !row.refresh_failed)) return row;
  if (row.retry_after && row.retry_after > now()) return row;

  const sessionCheck = manual
    ? `AND EXISTS (SELECT 1 ${activeSessionSql})`
    : "";
  const sessionArgs = manual ? [userId, c.get("session").token_hash] : [];
  const freshnessCheck = manual
    ? ""
    : "AND (checked_at IS NULL OR checked_at <= ? OR refresh_failed = 1)";
  const freshnessArgs = manual
    ? []
    : [new Date(Date.now() - day).toISOString()];
  const leaseId = newId();
  const lease = await c.env.DB.prepare(
    `UPDATE faceit_links SET refresh_id = ?, retry_after = ?
     WHERE id = ? AND unlinked_at IS NULL AND ${activePlayer}
     AND (retry_after IS NULL OR retry_after <= ?) ${freshnessCheck} ${sessionCheck}`,
  )
    .bind(
      leaseId,
      new Date(Date.now() + 30000).toISOString(),
      row.id,
      now(),
      ...freshnessArgs,
      ...sessionArgs,
    )
    .run();
  if (lease.meta.changes === 1) {
    const data = await fetchPlayerDetails(c.env, row.player_id).catch(
      () => null,
    );
    const assignment = data
      ? "nickname = ?, level = ?, checked_at = ?, refresh_failed = 0, retry_after = NULL"
      : "refresh_failed = 1, retry_after = ?";
    const values = data
      ? [data.nickname, data.level, now()]
      : [new Date(Date.now() + retryInterval).toISOString()];
    await c.env.DB.prepare(
      `UPDATE faceit_links SET ${assignment}, refresh_id = NULL
       WHERE id = ? AND refresh_id = ? AND unlinked_at IS NULL AND ${activePlayer} ${sessionCheck}`,
    )
      .bind(...values, row.id, leaseId, ...sessionArgs)
      .run();
  }
  return loadLink(c, userId);
}

export async function readFaceit(c: Context<AppEnv>, userId: string) {
  const row = await refresh(c, userId, false);
  return row && profile(row);
}

export async function readOwnFaceit(c: Context<AppEnv>, userId: string) {
  return ownProfile(await loadLink(c, userId));
}

export async function refreshOwnFaceit(c: Context<AppEnv>) {
  return ownProfile(await refresh(c, c.get("account").id, true));
}
