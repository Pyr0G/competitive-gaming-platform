import { createHmac, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { accountExportGrantSeconds } from "../shared/account-export";
import type {
  ExportAccount,
  ExportGameAccount,
  ExportLink,
  ExportMembership,
  ExportPage,
} from "../shared/account-export";
import {
  activeSessionSql,
  csrfGuard,
  fail,
  readJson,
  requireAuth,
  sha256,
  throttle,
  toGaming,
  type AppEnv,
  type GamingRow,
} from "./core";
import { verifyPassword } from "./passwords";

const pageSize = 100;
const position = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const bodySchema = z.union([
  z.object({ currentPassword: z.string().min(1).max(1024) }).strict(),
  z
    .object({
      token: z.string().regex(/^[a-f0-9]{64}$/),
      linksAfter: position,
      membershipsAfter: position,
      messagesAfter: position,
    })
    .strict(),
]);

type AccountRow = Omit<ExportAccount, "gaming"> & GamingRow;
type LinkRow = ExportLink & { row_id: number };
type MembershipRow = ExportMembership & { row_id: number };
type MessageRow = {
  row_id: number;
  conversation_id: string;
  createdAt: string;
  body: string;
};

export const accountExportRouter = new Hono<AppEnv>();

accountExportRouter.post(
  "/account/privacy/export",
  requireAuth,
  csrfGuard,
  async (c) => {
    const db = c.env.DB;
    const owner = c.get("account").id;
    const session = c.get("session").token_hash;
    const body = await readJson(c, bodySchema);
    const first = "currentPassword" in body;
    const token = first ? randomBytes(32).toString("hex") : body.token;
    const tokenHash = await sha256(token);
    const positions = first
      ? { linksAfter: 0, membershipsAfter: 0, messagesAfter: 0 }
      : body;

    if (first) {
      await throttle(c, `privacy:export:${owner}`, 10, 3600);
      const hash = await db
        .prepare(`SELECT password_hash ${activeSessionSql}`)
        .bind(owner, session)
        .first<string>("password_hash");
      if (!hash) fail(401, "UNAUTHENTICATED");
      if (!(await verifyPassword(c, body.currentPassword, hash)))
        fail(401, "INVALID_CREDENTIALS");
      const grant = await db
        .prepare(
          `INSERT INTO account_export_grants (session_hash, token_hash, expires_at, last_link, last_membership, last_message)
       SELECT sessions.token_hash, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now',?),
         (SELECT COALESCE(MAX(rowid),0) FROM faceit_links WHERE user_id = users.id),
         (SELECT COALESCE(MAX(rowid),0) FROM team_members WHERE user_id = users.id),
         (SELECT COALESCE(MAX(id),0) FROM messages WHERE sender_id = users.id)
       ${activeSessionSql} AND users.password_hash = ?
       ON CONFLICT(session_hash) DO UPDATE SET token_hash = excluded.token_hash,
         expires_at = excluded.expires_at, last_link = excluded.last_link,
         last_membership = excluded.last_membership, last_message = excluded.last_message`,
        )
        .bind(
          tokenHash,
          `+${accountExportGrantSeconds} seconds`,
          owner,
          session,
          hash,
        )
        .run();
      if (!grant.meta.changes) fail(401, "UNAUTHENTICATED");
    } else {
      await throttle(c, `privacy:export-pages:${owner}`, 600, 60);
    }

    const grantSql =
      "FROM account_export_grants WHERE session_hash = ? AND token_hash = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')";
    const grantedOwnerSql = `SELECT users.id ${activeSessionSql} AND EXISTS (SELECT 1 ${grantSql})`;
    const statements = [
      db
        .prepare(
          `SELECT owner_id AS id, username, email, email_verified_at AS emailVerifiedAt,
      bio, created_at AS createdAt, language, locale, time_zone AS timeZone, game_role, availability, spoken_languages
      FROM privacy_export_accounts WHERE owner_id = (${grantedOwnerSql})`,
        )
        .bind(owner, session, session, tokenHash),
      db
        .prepare(
          `SELECT row_id, playerId, nickname, level, linkedAt, unlinkedAt FROM privacy_export_faceit_links
      WHERE owner_id = ? AND row_id > ? AND row_id <= (SELECT last_link ${grantSql})
      ORDER BY row_id LIMIT ?`,
        )
        .bind(owner, positions.linksAfter, session, tokenHash, pageSize + 1),
      db
        .prepare(
          `SELECT row_id, name, tag, game, role, position, joinedAt FROM privacy_export_team_memberships
      WHERE owner_id = ? AND row_id > ? AND row_id <= (SELECT last_membership ${grantSql})
      ORDER BY row_id LIMIT ?`,
        )
        .bind(
          owner,
          positions.membershipsAfter,
          session,
          tokenHash,
          pageSize + 1,
        ),
      db
        .prepare(
          `SELECT row_id, conversation_id, body, createdAt FROM privacy_export_messages
      WHERE owner_id = ? AND row_id > ? AND row_id <= (SELECT last_message ${grantSql})
      ORDER BY row_id LIMIT ?`,
        )
        .bind(owner, positions.messagesAfter, session, tokenHash, pageSize + 1),
    ];
    if (first) {
      statements.push(
        db
          .prepare(
            `SELECT provider, game, lookup, region, external_id AS externalId,
        display_name AS displayName, elo, skill_level AS skillLevel, rank_label AS rankLabel,
        play_hours AS playHours, verification, source, synced_at AS syncedAt,
        verified_at AS verifiedAt, created_at AS linkedAt
        FROM player_game_accounts WHERE user_id = (${grantedOwnerSql}) ORDER BY provider LIMIT 3`,
          )
          .bind(owner, session, session, tokenHash),
      );
    }
    const [accounts, links, memberships, messages, gameAccounts] =
      await db.batch<
        AccountRow | LinkRow | MembershipRow | MessageRow | ExportGameAccount
      >(statements);
    const account = accounts.results[0] as AccountRow | undefined;
    if (!account) fail(409, "EXPORT_EXPIRED");
    const linkRows = links.results.slice(0, pageSize) as LinkRow[];
    const memberRows = memberships.results.slice(
      0,
      pageSize,
    ) as MembershipRow[];
    const messageRows = messages.results.slice(0, pageSize) as MessageRow[];
    const { game_role, availability, spoken_languages, ...profile } = account;
    const page: ExportPage = {
      version: 1,
      account: {
        ...profile,
        gaming: toGaming({ game_role, availability, spoken_languages }),
      },
      faceitLinks: linkRows.map(
        ({ playerId, nickname, level, linkedAt, unlinkedAt }) => ({
          playerId,
          nickname,
          level,
          linkedAt,
          unlinkedAt,
        }),
      ),
      teamMemberships: memberRows.map(
        ({ name, tag, game, role, position, joinedAt }) => ({
          name,
          tag,
          game,
          role,
          position,
          joinedAt,
        }),
      ),
      messages: messageRows.map(({ conversation_id, body, createdAt }) => ({
        conversation: createHmac("sha256", tokenHash)
          .update(conversation_id)
          .digest("hex")
          .slice(0, 24),
        body,
        createdAt,
      })),
    };
    if (gameAccounts)
      page.gameAccounts = gameAccounts.results as ExportGameAccount[];
    if (
      [links, memberships, messages].some(
        (result) => result.results.length > pageSize,
      )
    ) {
      page.continuation = {
        token,
        linksAfter: linkRows.at(-1)?.row_id ?? positions.linksAfter,
        membershipsAfter:
          memberRows.at(-1)?.row_id ?? positions.membershipsAfter,
        messagesAfter: messageRows.at(-1)?.row_id ?? positions.messagesAfter,
      };
    }
    c.header("Content-Disposition", 'attachment; filename="cgp-account.json"');
    return c.json(page);
  },
);
