# Account privacy

## Export and deletion

Players can open **Your account** to download a JSON file or permanently delete their account. Each action requires the current password and an active session. Deletion also requires a separate confirmation. The download includes account and gaming preferences, FACEIT link details, linked game accounts, current team memberships with roster positions and messages the player wrote. Messages have per-export conversation labels. Received messages, participant identifiers, private reports, moderation notices and sign-in secrets are excluded.

Deletion immediately revokes sessions and outstanding account challenges and removes login credentials, contact details, the public profile, linked game accounts and cached FACEIT data. Other participants can still read their own ordinary messages in a closed conversation. Chat displays a deletion notice for the departing player's messages and for moderation notices involving that player. The hourly cleanup erases the underlying text in bounded batches and resumes unfinished work on later runs. Previously downloaded files and copies that participants have made themselves are outside CGP's control.

CGP keeps a stripped account record for the 30-day recovery window. After that window, scheduled cleanup removes the record once its last reference is gone. For example, an existing conversation, article byline, moderation decision or active FACEIT sanction can still require the account ID.

The FACEIT transfer cooldown runs for seven days from unlinking or deletion of a linked account. If the owner is banned at deletion, `faceit_privacy_reservations` keeps the account reference in `sanction_user_id` and the original ban deadline in `sanction_until`. A restriction with an account reference and a null deadline is indefinite. The cooldown deadline in `expires_at` is independent. A new owner can link only after both restrictions end.

Linking checks both deadlines immediately. Hourly cleanup clears expired sanction references and removes reservations once both restrictions end. To lift a deleted account's sanction after an authorized appeal, clear both `sanction_user_id` and `sanction_until` on the verified reservation. Preserve `expires_at`.

Membership ends when an account is deleted. A captain can offer the role to a current member on the team profile. The nominee accepts or declines under **Teams → Captaincy offers**. The captain can withdraw a pending offer. Acceptance completes the transfer. Deleting the only member disbands the team. If members remain without a captain, the roster and its usual visibility are preserved. Team management pauses until a moderator opens the team from the moderation center, records a reason, offers the role to a remaining member and that player accepts. A moderator can withdraw a pending offer while the team has no captain.

[Team archives and tournament lineups](TEAMS.md#closure-and-tournament-history) retain team identities, roles, positions and results. Account erasure clears player and FACEIT references from those records. During an active CS2 event, `lineup_faceit_reservations` holds only the event and FACEIT player IDs to prevent duplicate participation. Completion or cancellation removes those reservations. They do not affect ordinary account linking. The public history omits erased and banned players. An active tournament lock remains in force after erasure. Deletion also clears account IDs on windows, registrations, lobbies, reports and dispute decisions. Scores, dispute text, notes and evidence links remain attached to their matches. Keep personal details out of evidence. Substitutions during an event are planned. The Guide uses separate examples.

## Steam accounts

The public [Steam disclosure](GAME_ACCOUNTS.md#steam-privacy-and-authorization) is available at `/privacy#steam`. The current storage countries must be confirmed before live linking. The SteamID64, display name, available CS2 hours, verification, accepted policy version and countries, and timestamps are stored on the owner's link. A ten-minute request stores a digest of a random state and is tied to the session. Completion clears the request. The hourly cleanup removes expired requests in bounded batches.

Only a verified link with the current disclosure can appear publicly. Unlinking removes the active link and stops publication. Before restoring a backup, reconcile Steam unlinks and erasures since the restore point. Remove obsolete Steam links, pending requests and cached Steam data before reopening the service. Preserve only the minimal recovery record needed during the backup window.

## Requests without an active account

The public **Privacy requests** link in the footer opens `/privacy`. Banned or locked-out players and anyone requesting broader access can enter a reply address and select a request type. The form stores a private operator request and gives the same acknowledgement independently of account existence. It does not send an export or change an account.

Operators with database access should check `privacy_requests` each working day, oldest first. Contact the requester privately. Verify control of the account using the previously verified address or another independently established ownership record. Collect only what is needed to verify the request. Respond through the verified channel and delete the intake row when the request is closed. Review outstanding requests until completion.

For a verified deletion, bind the immutable account ID to the same transition used by self-service. This also handles a banned account without lifting its sanction.

```sql
UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = ?1 AND deleted_at IS NULL;
```

For a verified export, query the following projections with a bound owner ID. They include the player's own data. Keep the five result sets in a JSON file delivered through the verified private channel. The conversation label below is meaningful only inside this file. For a broader access request, review additional personal data individually and redact third-party information before delivery.

```sql
SELECT username, email, email_verified_at, bio, created_at, language, locale,
       time_zone, game_role, availability, spoken_languages
FROM privacy_export_accounts WHERE owner_id = ?1;

SELECT playerId, nickname, level, linkedAt, unlinkedAt
FROM privacy_export_faceit_links WHERE owner_id = ?1 ORDER BY row_id;

SELECT provider, game, lookup, region, external_id AS externalId,
       display_name AS displayName, elo, skill_level AS skillLevel,
       rank_label AS rankLabel, play_hours AS playHours, verification, source,
       synced_at AS syncedAt, verified_at AS verifiedAt, created_at AS linkedAt
FROM player_game_accounts WHERE user_id = ?1 ORDER BY provider LIMIT 3;

SELECT name, tag, game, role, joinedAt
FROM privacy_export_team_memberships WHERE owner_id = ?1 ORDER BY row_id;

SELECT dense_rank() OVER (ORDER BY conversation_id) AS conversation, body, createdAt
FROM privacy_export_messages WHERE owner_id = ?1 ORDER BY row_id;
```

## Moderation evidence

The administrator report view keeps the original bounded snapshot while a case is open. Resolving a report starts a 90-day retention period. To accept an appeal before expiry, an operator reopens the case as shown below. The moderator's next resolution sets a new final closure time. A dispute hold must identify a specific reason and expiry. Each review can authorize up to 90 more days. Delete the hold as soon as its reason no longer applies.

```sql
UPDATE reports SET status = 'open', resolution = NULL, resolved_by = NULL, resolved_at = NULL
WHERE id = ?1 AND status = 'resolved' AND id NOT IN (SELECT id FROM expired_reports);

INSERT INTO report_holds(report_id, reason, expires_at)
SELECT id, ?2, ?3 FROM reports WHERE id = ?1 AND id NOT IN (SELECT id FROM expired_reports)
ON CONFLICT(report_id) DO UPDATE SET reason = excluded.reason,
  reviewed_at = excluded.reviewed_at, expires_at = excluded.expires_at;
```

Use UTC ISO timestamps with milliseconds. Expired cases and their resolution notes disappear from the moderation API immediately. An hourly Worker trigger removes expired reports, evidence snapshots, linked audit notes and expired holds in batches. Once both participants have deleted their accounts and the last retained report for the conversation is gone, scheduled cleanup also removes the message history and then the empty conversation. If a run is interrupted, later runs resume the remaining work.

## Backups and restoration

D1 Time Travel keeps seven days of recovery history on Workers Free and 30 days on Workers Paid. Restrict access to recovery copies. Expire any separate operator backups and the corresponding private recovery records within 30 days. [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

Keep a restricted recovery record independent of the database being restored. Record erased immutable IDs and erasure times, fulfilled intake IDs, final case decisions and hold expiries needed within the backup window. Keep an authoritative copy of active deleted-account FACEIT reservations with each `player_id`, original `expires_at`, current `sanction_user_id` and `sanction_until`. Update the copy when a reservation is created or a sanction ends. Before a planned restore, pause traffic and scheduled cleanup, and reconcile the recovery records against the current database. Include cases purged since the chosen restore point. Keep snapshot evidence and message bodies out of the recovery record.

Restore into isolation and apply the current migrations. Reconcile roster changes and accepted captain handovers that preceded each deletion, then replay each account erasure by immutable ID with its original UTC time. The erasure trigger derives FACEIT reservations from the restored link history, which can differ from the links held at deletion. After every erasure has run, replace the reconstructed reservation set with the authoritative set of current sanctions and unexpired cooldowns. Restore both original deadlines independently and preserve any indefinite sanctions. Remove reservations absent from that set. Reconcile any conflicting restored FACEIT ownership before reopening.

Reconcile active events and their identity reservations, subsequent team handovers, case closures and holds, remove fulfilled intake rows, then run the scheduled cleanup in isolation to resume message scrubbing and purge expired data. Revoke restored sessions, pending email, Steam and FACEIT challenges and export grants.

On every restore, clear all team invitations by running [the invitation revocation script](revoke-restored-invitations.sql) in isolation once migration 0035 is in place. A snapshot can make a redeemed, replaced or revoked code usable again. Confirm that `SELECT COUNT(*) FROM team_invitations;` returns zero. In a recovery rehearsal with synthetic accounts, verify that a pre-restore code fails both preview and redemption and that a captain can issue a fresh invitation. Keep codes out of logs and recovery records.

Verify that erased accounts cannot sign in or appear in search, chat history and notifications hide erased text, expired evidence cannot be read, and the correct FACEIT identities are still reserved through the original deadlines. Reopen traffic and resume the hourly trigger once these checks pass. Keep an unverifiable restore offline.
