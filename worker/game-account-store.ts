import type {
  GameAccountProvider,
  GameAccountSource,
  GameAccountVerification,
  OwnGameAccount,
  PublicGameAccount,
  RiotRegion,
} from "../shared/game-accounts";
import type { Game } from "../shared/contracts";
import { activeSessionSql, newId, now } from "./core";
import type { ProviderProfile } from "./game-account-providers";

export interface GameAccountRow {
  id: string;
  user_id: string;
  provider: GameAccountProvider;
  game: Game;
  lookup: string;
  region: RiotRegion | null;
  external_id: string;
  display_name: string;
  elo: number | null;
  skill_level: number | null;
  rank_label: string | null;
  play_hours: number | null;
  verification: GameAccountVerification;
  source: GameAccountSource;
  synced_at: string;
  verified_at: string | null;
  created_at: string;
  steam_policy: string | null;
}

const columns = `id, user_id, provider, game, lookup, region, external_id, display_name, elo,
  skill_level, rank_label, play_hours, verification, source, synced_at, verified_at, created_at, steam_policy`;

export function toPublic(row: GameAccountRow): PublicGameAccount {
  return {
    provider: row.provider,
    game: row.game,
    displayName: row.display_name,
    elo: row.elo,
    skillLevel: row.skill_level,
    rankLabel: row.rank_label,
    playHours: row.play_hours,
    verification: row.verification,
    source: row.source,
    syncedAt: row.synced_at,
  };
}

export function requiresSteamRelink(
  row: GameAccountRow,
  policy: string | null,
) {
  return (
    row.provider === "steam" &&
    row.source === "live" &&
    (!policy || row.steam_policy !== policy || row.verification !== "verified")
  );
}

export function toOwn(
  row: GameAccountRow,
  policy: string | null,
): OwnGameAccount {
  return {
    ...toPublic(row),
    lookup: row.lookup,
    region: row.region,
    externalId: row.external_id,
    ...(requiresSteamRelink(row, policy) ? { steamRelinkRequired: true } : {}),
    verifiedAt: row.verified_at,
    linkedAt: row.created_at,
  };
}

export function listOwn(db: D1Database, userId: string) {
  return db
    .prepare(
      `SELECT ${columns} FROM player_game_accounts WHERE user_id = ?
       ORDER BY CASE provider WHEN 'faceit' THEN 0 WHEN 'steam' THEN 1 ELSE 2 END`,
    )
    .bind(userId)
    .all<GameAccountRow>();
}

export function findOwn(
  db: D1Database,
  userId: string,
  provider: GameAccountProvider,
) {
  return db
    .prepare(
      `SELECT ${columns} FROM player_game_accounts WHERE user_id = ? AND provider = ?`,
    )
    .bind(userId, provider)
    .first<GameAccountRow>();
}

export function listVerified(db: D1Database, playerId: string) {
  return db
    .prepare(
      `SELECT ${columns} FROM player_game_accounts
       WHERE user_id = ?1 AND verification = 'verified'
         AND EXISTS (SELECT 1 FROM unbanned_users WHERE id = ?1)
       ORDER BY provider`,
    )
    .bind(playerId)
    .all<GameAccountRow>();
}

export function verifiedByOther(
  db: D1Database,
  userId: string,
  provider: GameAccountProvider,
  externalId: string,
  source: GameAccountSource,
) {
  return db
    .prepare(
      `SELECT 1 AS taken FROM player_game_accounts
       WHERE provider = ? AND external_id = ? AND source = ? AND verification = 'verified'
         AND user_id <> ?`,
    )
    .bind(provider, externalId, source, userId)
    .first<{ taken: number }>();
}

export function writeState(
  db: D1Database,
  row: GameAccountRow,
  sessionHash: string,
) {
  return db
    .prepare(
      `SELECT EXISTS (SELECT 1 ${activeSessionSql}) AS active,
              EXISTS (SELECT 1 FROM player_game_accounts WHERE id = ? AND external_id = ? AND verification = 'pending') AS linked`,
    )
    .bind(row.user_id, sessionHash, row.id, row.external_id)
    .first<{ active: number; linked: number }>();
}

export interface SaveAccount {
  userId: string;
  sessionHash: string;
  provider: GameAccountProvider;
  lookup: string;
  region: RiotRegion | null;
  profile: ProviderProfile;
  source: GameAccountSource;
  fetchedAt: string;
}

export function saveAccount(db: D1Database, input: SaveAccount) {
  const { profile } = input;
  return db
    .prepare(
      `INSERT INTO player_game_accounts (id, user_id, provider, game, lookup, region, external_id,
         display_name, elo, skill_level, rank_label, play_hours, verification, source, synced_at, verified_at)
       SELECT ?1, owner.id, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11,
         CASE WHEN link.id IS NULL THEN 'pending' ELSE 'verified' END, ?12, ?13,
         CASE WHEN link.id IS NOT NULL THEN ?14 END
       FROM (SELECT users.id ${activeSessionSql}) AS owner
       LEFT JOIN faceit_links AS link ON ?2 = 'faceit' AND ?12 = 'live'
         AND link.user_id = owner.id AND link.player_id = ?6 AND link.unlinked_at IS NULL
       WHERE true
       ON CONFLICT (user_id, provider) DO UPDATE SET id = excluded.id, game = excluded.game, lookup = excluded.lookup,
         region = excluded.region, external_id = excluded.external_id, display_name = excluded.display_name,
         elo = excluded.elo, skill_level = excluded.skill_level, rank_label = excluded.rank_label,
         play_hours = excluded.play_hours, verification = excluded.verification, source = excluded.source,
         synced_at = excluded.synced_at, verified_at = excluded.verified_at, steam_policy = NULL,
         created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       RETURNING ${columns}`,
    )
    .bind(
      newId(),
      input.provider,
      profile.game,
      input.lookup,
      input.region,
      profile.externalId,
      profile.displayName,
      profile.elo,
      profile.skillLevel,
      profile.rankLabel,
      profile.playHours,
      input.source,
      input.fetchedAt,
      now(),
      input.userId,
      input.sessionHash,
    )
    .first<GameAccountRow>();
}

export function syncAccount(
  db: D1Database,
  row: GameAccountRow,
  sessionHash: string,
  profile: ProviderProfile,
  fetchedAt: string,
) {
  return db
    .prepare(
      `UPDATE player_game_accounts SET display_name = ?1, elo = ?2, skill_level = ?3,
         rank_label = ?4, play_hours = ?5, synced_at = ?6
       WHERE id = ?7 AND external_id = ?8 AND source = ?9 AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING ${columns}`,
    )
    .bind(
      profile.displayName,
      profile.elo,
      profile.skillLevel,
      profile.rankLabel,
      profile.playHours,
      fetchedAt,
      row.id,
      row.external_id,
      row.source,
      row.user_id,
      sessionHash,
    )
    .first<GameAccountRow>();
}

export function markVerified(
  db: D1Database,
  row: GameAccountRow,
  sessionHash: string,
) {
  return db
    .prepare(
      `UPDATE player_game_accounts SET verification = 'verified', verified_at = ?
       WHERE id = ? AND external_id = ? AND source = ? AND verification = 'pending'
         AND (source = 'sandbox' OR
           (provider = 'faceit' AND EXISTS (
             SELECT 1 FROM faceit_links WHERE user_id = player_game_accounts.user_id
               AND player_id = player_game_accounts.external_id AND unlinked_at IS NULL
           )))
         AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING ${columns}`,
    )
    .bind(now(), row.id, row.external_id, row.source, row.user_id, sessionHash)
    .first<GameAccountRow>();
}

export function removeAccount(
  db: D1Database,
  userId: string,
  sessionHash: string,
  provider: GameAccountProvider,
) {
  return db
    .prepare(
      `DELETE FROM player_game_accounts WHERE user_id = ? AND provider = ?
       AND EXISTS (SELECT 1 ${activeSessionSql})`,
    )
    .bind(userId, provider, userId, sessionHash)
    .run();
}
