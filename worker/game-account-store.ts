import type {
  GameAccountProvider,
  GameAccountSource,
  GameAccountVerification,
  OwnGameAccount,
  PublicGameAccount,
  RiotRegion,
} from "../shared/game-accounts";
import type { Game } from "../shared/contracts";
import { activeSessionSql, newId, now, sha256 } from "./core";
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
}

const columns = `id, user_id, provider, game, lookup, region, external_id, display_name, elo,
  skill_level, rank_label, play_hours, verification, source, synced_at, verified_at, created_at`;

export async function verificationCode(
  userId: string,
  provider: GameAccountProvider,
  externalId: string,
) {
  const digest = await sha256(
    `cgp-game-account:${userId}:${provider}:${externalId}`,
  );
  return `CGP-${digest.slice(0, 6).toUpperCase()}`;
}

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

export async function toOwn(row: GameAccountRow): Promise<OwnGameAccount> {
  return {
    ...toPublic(row),
    lookup: row.lookup,
    region: row.region,
    externalId: row.external_id,
    verificationCode: await verificationCode(
      row.user_id,
      row.provider,
      row.external_id,
    ),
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
         AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND banned_at IS NULL AND deleted_at IS NULL)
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

export function activeFaceitPlayer(db: D1Database, userId: string) {
  return db
    .prepare(
      "SELECT player_id FROM faceit_links WHERE user_id = ? AND unlinked_at IS NULL",
    )
    .bind(userId)
    .first<string>("player_id");
}

export interface SaveAccount {
  userId: string;
  sessionHash: string;
  provider: GameAccountProvider;
  lookup: string;
  region: RiotRegion | null;
  profile: ProviderProfile;
  source: GameAccountSource;
  verified: boolean;
}

export function saveAccount(db: D1Database, input: SaveAccount) {
  const timestamp = now();
  const { profile } = input;
  return db
    .prepare(
      `INSERT INTO player_game_accounts (id, user_id, provider, game, lookup, region, external_id,
         display_name, elo, skill_level, rank_label, play_hours, verification, source, synced_at, verified_at)
       SELECT ?, users.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? ${activeSessionSql}
       ON CONFLICT (user_id, provider) DO UPDATE SET game = excluded.game, lookup = excluded.lookup,
         region = excluded.region, external_id = excluded.external_id, display_name = excluded.display_name,
         elo = excluded.elo, skill_level = excluded.skill_level, rank_label = excluded.rank_label,
         play_hours = excluded.play_hours, verification = excluded.verification, source = excluded.source,
         synced_at = excluded.synced_at, verified_at = excluded.verified_at,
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
      input.verified ? "verified" : "pending",
      input.source,
      timestamp,
      input.verified ? timestamp : null,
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
  source: GameAccountSource,
) {
  return db
    .prepare(
      `UPDATE player_game_accounts SET display_name = ?1, elo = ?2, skill_level = ?3,
         rank_label = ?4, play_hours = ?5, source = ?6, synced_at = ?7,
         verification = CASE WHEN source = ?6 THEN verification ELSE 'pending' END,
         verified_at = CASE WHEN source = ?6 THEN verified_at ELSE NULL END
       WHERE id = ?8 AND external_id = ?9 AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING ${columns}`,
    )
    .bind(
      profile.displayName,
      profile.elo,
      profile.skillLevel,
      profile.rankLabel,
      profile.playHours,
      source,
      now(),
      row.id,
      row.external_id,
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
       WHERE id = ? AND external_id = ? AND verification = 'pending'
         AND EXISTS (SELECT 1 ${activeSessionSql})
       RETURNING ${columns}`,
    )
    .bind(now(), row.id, row.external_id, row.user_id, sessionHash)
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
