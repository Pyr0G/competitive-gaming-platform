# Deployment

## Current status

CGP 0.1.0 was deployed to Cloudflare on 2026-11-21 using a Worker, static assets, a fresh D1 database, and a private SQLite-class password-hashing Durable Object. A custom HTTPS domain is connected. Deployment was manual; no automatic GitHub build/deploy workflow is configured.

Local Worker, D1, and password-hashing configuration still runs without a Cloudflare account or remote resources. Production configuration and identifiers are retained in ignored operator storage, separate from `wrangler.local.jsonc`. Local users, passwords, messages, and administrator grants were not copied to hosting.

Use the [README](../README.md#run-locally) and [local testing guide](LOCAL_TESTING.md). `pnpm dev` and `pnpm preview` run locally. Database scripts explicitly pass `--local`.

## Hosting design

CGP targets Cloudflare Free allowances: static React assets and a Worker API, D1 application data, and a private SQLite-class Durable Object for native scrypt password hashing. The hashing object does not persist user records. Its separate compute boundary avoids putting hashing in an ordinary Worker's short Free CPU budget.

Cloudflare documents [Free SQLite-backed objects and quota behavior](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Durable Object CPU limits](https://developers.cloudflare.com/durable-objects/platform/limits/), and [Worker CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time). Free quotas are finite; requests and storage operations can fail when an allowance is exhausted. Chat uses polling with slower closed-chat intervals, hidden-document suspension, and failure backoff. This does not imply unlimited free traffic.

Local compatibility does not establish hosted resource usage. Cloudflare's [runtime limits are not enforced locally](https://developers.cloudflare.com/workers/wrangler/configuration/#limits). Verify actual Free-account CPU outcomes, quotas, failure handling, and expected traffic before hosted-release approval.

## Initial hosted verification

The initial release passed HTTPS page/API health checks and 21 bounded checks using temporary synthetic accounts: native password hashing and verification, Secure host-only HttpOnly sessions, public/private data separation, search, origin and CSRF denial, ordinary-user administrator denial, idempotent chat, unread/read state, blocking, reports, logout, and sign-in. The synthetic accounts and their test records were removed using their exact generated IDs.

Both versioned migrations applied to fresh hosted storage. An initial schema export was restored into isolated local storage and checked for its tables and inbox triggers. This is a fresh-database recovery check, not proof of recovery under an incident or with substantial production history.

The release uses a trusted HTTPS `APP_ORIGIN`, excludes `LOCAL_DEV`, keeps the private hashing binding, and runs the Worker before assets to apply security headers. Public development/preview URLs are disabled. These representative hosted checks do not establish sustained capacity, future quota headroom, long-term reliability, or absence of every vulnerability.

## Subsequent releases and remaining verification

An approved release must preserve the resources, trusted HTTPS origin, cookies, domain routing, schema rollout, recovery, and service limits. Production authentication fails closed without an explicit trusted HTTPS origin. Loopback-only `LOCAL_DEV` behavior must not be enabled for hosting.

| Release requirement | Current evidence and remaining work |
| --- | --- |
| Runtime and bindings | Hosted D1 and private native hashing passed representative flows. Preserve the bindings and SQLite-class migration during updates. |
| Origin and cookies | Hosted checks verified HTTPS responses, Secure host-only cookies, origin/CSRF checks, and strict headers. Recheck after origin, routing, or security-configuration changes. |
| Static assets and headers | Both local and hosted configurations run the Worker before assets. Preserve that behavior or verify equivalent asset headers. Worker-first asset requests consume Worker allowance; include them in capacity estimates. |
| Database rollout | Both current migrations applied to fresh hosted storage; local integration tests cover an existing-data upgrade. Test later upgrades with disposable copies first. Plan large backfills against D1 limits. |
| Capacity | Synchronization uses indexed inbox state, atomic counters, and a server limit. Representative flows passed; sustained load and realistic usage capacity remain unverified. Include rate-counter and chat writes in estimates. |
| Recovery | An initial schema export/isolated restore passed. Establish retention, rehearse recovery with representative data, and document revision-specific rollback before updates. |
| Security review | Existing source review and hosted smoke checks cover different evidence. Run dependency checks and Codex Security after implementation changes, and confirm changed security boundaries on the approved hosted environment. |

D1 has separate [SQL and storage limits](https://developers.cloudflare.com/d1/platform/limits/) and [read/write allowances](https://developers.cloudflare.com/d1/platform/pricing/). The current implementation avoids `LIKE` patterns for player search and bounds synchronization work independently of unread-message history. These local compatibility checks do not establish how many hosted users the application can support.

## Operator workflow

Build with `pnpm build`. Use a separately maintained production configuration pointing to the generated Worker bundle and client assets, with real bindings, the exact trusted HTTPS origin, `LOCAL_DEV` absent, and existing domain settings preserved. Never deploy `wrangler.local.jsonc` or its generated local configuration directly.

For the initial operator setup, the ignored production file is `.wrangler/release/wrangler.json`. After reviewing that file and confirming the intended account, resource IDs, domain configuration, and revision, use `pnpm exec wrangler deploy --config .wrangler/release/wrangler.json`. Hosted migrations require explicit `--remote` and the production configuration; ordinary `pnpm db:migrate` and `pnpm db:sql` remain local-only. Database exports and credentials must also remain ignored.

Cloudflare's official Wrangler tool needs the deployment-specific Workers Scripts permission and D1 write access, along with required account/user information. The general Workers permission alone was insufficient for deployment. Use protected operating-system credential storage where available and remove the local sign-in with `pnpm exec wrangler logout` after a temporary deployment session. Review any new permission request before authorizing it.

Review authentication, moderation, localization, accessibility, dependencies, and Codex Security findings against each release revision. Resolve validated vulnerabilities, test migrations with disposable data, and verify restoration and rollback. Record what was actually tested separately from unverified behavior.

Keep deployment-specific identifiers, credentials, and private operator records outside this public documentation.

## Account email delivery

Account activation, recovery and email changes have a local implementation. A future hosted release needs a verified Resend sending domain, a sending-only `RESEND_API_KEY` scoped to that domain, a matching `EMAIL_FROM` sender, and the exact HTTPS `APP_ORIGIN`. Keep the key in Worker secrets and keep live configuration outside version control. Disable click and open tracking for account mail on the sending domain. See the [Resend domain guide](https://resend.com/docs/dashboard/domains/introduction) and [send email API](https://resend.com/docs/api-reference/emails/send-email).

Migrations 0017 through 0022 must precede the matching Worker and client. Existing players retain password sign-in while they verify their private email addresses. The local outbox is written only in loopback development mode. For an authorized release, verify activation, recovery, address changes and delivery of notices to operator-controlled addresses using the real sender. Local testing uses captured messages and a simulated Resend response.

In a rolling 24-hour window CGP accepts 60 activation requests and 10 account email verification or change requests by default. An individual player can request up to three address confirmations or changes during that window. Each pool counts accepted requests regardless of address availability. When either pool fills, CGP returns a temporary rate limit and a retry interval.

Password recovery admits up to 10 requests per rolling day by default after the hourly IP and address checks pass. Each admitted request consumes one slot, including requests that produce no email. One source IP can use up to three slots, reduced to half the daily limit rounded down for smaller pools, with a minimum of one. A verified account can receive up to three recovery links per rolling day across all sources. When a daily allowance fills, the public request still receives the usual acknowledgment. Links already issued remain usable until they expire or a security change invalidates them. Set `EMAIL_ACTIVATION_DAILY_LIMIT`, `EMAIL_CHANGE_DAILY_LIMIT` and `EMAIL_RECOVERY_DAILY_LIMIT` together to fit the sender's allowance. Allow for one additional notice per completed reset or verified address change, including completions for links issued in the preceding window.

If the sender or API key is missing, link requests return HTTP 503 before issuing a challenge or consuming a mail allowance. During delivery, the Worker retries a network or server error once using the same Resend idempotency key. It also retries a temporary Resend rate limit when the requested delay is at most five seconds, waiting one second if the provider omits the delay. Daily and monthly provider quotas end the delivery attempt. A final failure logs the message kind. Public responses stay generic, and the player can request another link within the request limits. Notification delivery is best effort after a completed account change.

## Releasing FACEIT account linking

In FACEIT App Studio, register the production OAuth2 client with the exact HTTPS `APP_ORIGIN` followed by `/api/account/faceit/callback`. Select **Nickname (openid)** as the only scope. Create a **server-side** Data API key for the same app. The Worker uses the OAuth client to establish ownership and the Data API key to retrieve the public nickname and CS2 skill level. See [FACEIT account linking](https://docs.faceit.com/getting-started/authentication/oauth2/) and [FACEIT API keys](https://docs.faceit.com/getting-started/authentication/api-keys/).

For a manual release, stage the production values in the ignored operator file `.wrangler/release/faceit-secrets.json`. Use a JSON object with three nonempty string values named `FACEIT_CLIENT_ID`, `FACEIT_CLIENT_SECRET`, and `FACEIT_DATA_API_KEY`. Keep that file outside the static asset directory. Wrangler can upload these bindings together with the Worker version using [version secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

1. Build the release and package it with `pnpm exec wrangler deploy --config .wrangler/release/wrangler.json --dry-run`. Check the expected HTTPS origin, custom domain, D1 and password-hashing bindings, and that the client asset directory contains only public files.
2. During the approved cutover, use a short maintenance window and allow in-flight requests to finish. Record the current Worker version and a D1 recovery bookmark or private export. Check pending migrations and preserve any existing manual levels needed for recovery. Migration `0007_faceit_identity.sql` drops `users.game_level` and creates the FACEIT tables. The preceding Worker reads that column, and the new Worker reads the new tables even before any player links an account.
3. Confirm the three production credential values are present before changing D1. List pending migrations with `pnpm exec wrangler d1 migrations list DB --remote --config .wrangler/release/wrangler.json`. If a previous rollback restored the manual level column, follow the [rollback and retry procedure](#faceit-rollback-and-retry) before publication. Apply the reviewed migrations with `pnpm exec wrangler d1 migrations apply DB --remote --config .wrangler/release/wrangler.json`, then publish the matching Worker and assets with `pnpm exec wrangler deploy --config .wrangler/release/wrangler.json --secrets-file .wrangler/release/faceit-secrets.json`.
4. Verify an existing public profile and sign in with an operator-controlled test account. Complete consent on FACEIT and confirm the callback returns to CGP, the public nickname and CS2 level match the provider, and password-confirmed unlink removes the public connection. A player without a CS2 level can still link successfully. Reopen traffic after checking the matching schema and Worker. Previously open account pages may need a reload before saving the gaming profile.

### FACEIT rollback and retry

If publication fails after migration 0007, keep traffic paused while completing the Worker update. If the preceding Worker must serve traffic again, check `PRAGMA table_info(users)` on the release database. If `game_level` is absent, restore its original definition with `ALTER TABLE users ADD COLUMN game_level INTEGER CHECK(game_level BETWEEN 1 AND 10)`, then restore any required manual levels from the private backup before reactivating that Worker. Keep the FACEIT tables, ownership history and D1 migration record intact.

On the next cutover after this rollback, Wrangler skips migration 0007 because D1 still records it as applied. [D1 migration tracking](https://developers.cloudflare.com/d1/reference/migrations/)

1. Pause traffic, drain in-flight requests and take a fresh recovery point, including any manual levels edited since rollback.
2. Run the checks below on the release database. Expect one migration record and both FACEIT tables. Use the column list to determine whether `users.game_level` is present. Reconcile any missing migration record or FACEIT table before proceeding.
3. If `game_level` is present, run `ALTER TABLE users DROP COLUMN game_level` on the release database. Repeat the schema checks to confirm the column is absent, both FACEIT tables remain and 0007 is still recorded. Publish the matching Worker and complete the profile and consent checks above before reopening traffic.

```sql
SELECT name FROM d1_migrations WHERE name = '0007_faceit_identity.sql';
SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('faceit_links', 'faceit_link_requests');
PRAGMA table_info(users);
```

A full database restore to a point before 0007 can discard later writes, including ownership history. If that recovery path was used, confirm 0007 is pending and follow the normal migration and publication steps above.

## Releasing team moderation

The Worker preceding team moderation serves team records to guests without checking approval status. For an authorized release from that version, pause traffic and drain in-flight requests before applying migrations 0008–0011. Migration 0008 marks existing teams approved. New submissions start pending. Publish the matching Worker and assets together, then verify that guests cannot search the directory and an unrelated account cannot find or open a pending team.

Once moderated submissions exist, use a rollback version that enforces the same visibility rules on search, directory and roster reads and records team decisions in the audit log. If no compatible version is available, keep traffic paused while repairing the Worker. Restoring an earlier database snapshot can discard submissions and moderation history written after that snapshot.

### Team games

Apply migration `0012_team_game.sql` before publishing a Worker that reads team games. It adds a nullable column and preserves existing teams with an unknown game. Publish the matching interface and Worker together so the creation form and moderation queue send the selected game.

### Team suspension and captain alerts

Apply `0013_team_moderation.sql` and `0014_pending_team_alert_order.sql` before publishing the Worker and assets that use team suspension and captain alerts. Migration 0013 copies existing action records so approvals and rejections retain their team ID, name and tag after deletion. Migration 0014 updates the pending-alert index. Verify the upgrade on a disposable copy with approval history before rollout. Once teams have been suspended, any rollback Worker must enforce suspension on search, directory, profile and moderation status reads.

### Unread conversations

Apply `0015_unread_conversation_pages.sql` before releasing the paginated notifications menu. It indexes unread conversations by account and most recent message. Existing messages and read positions are preserved.

### Team status confirmations

Apply `0016_team_status_revision.sql` before releasing the updated moderation controls. The index lets the Worker look up the latest status decision for each team, including past restorations. Release the Worker and its matching assets together. A moderator with an older client must reload before submitting a team status change.

## Releasing account privacy

For an authorized release of account privacy, apply migrations 0023 through 0031 and publish the matching Worker and assets. When upgrading an earlier privacy build, pause traffic, operator erasures and scheduled jobs, then drain in-flight requests before applying the pending migrations. Migration 0027 imports outstanding moderator offers. Migration 0030 defers message scrubbing and requires the matching Worker to hide erased text while cleanup is pending. Resume traffic and the hourly cron trigger (`13 * * * *`) after the new Worker is active. Confirm that the operator monitors private requests and can replay erasures from a recovery record independent of the restored database. Verify scheduled cleanup with isolated data before a hosted release. See [backup restoration and retention](ACCOUNT_PRIVACY.md#backups-and-restoration).

Players with a tab open from an earlier release should reload it to refresh cached chat and notification previews after another player deletes their account.

After the first erasure, use a rollback version that hides deleted profiles and pending chat erasures on every read, resumes scrubbing, protects FACEIT reservations, audits moderator-assisted handovers, keeps teams with a vacant captain intact, and enforces report expiry in reads and scheduled cleanup. If a compatible version is unavailable, pause traffic and repair the release. Before reopening a restored database, replay subsequent erasures and privacy decisions as described in the restoration procedure above.

## Releasing post metadata and the integration cache

Before publishing the matching Worker and assets, apply `0032_post_tags.sql` and `0033_integration_cache.sql` in order. Existing posts receive the update tag and hex cover. The new post queries need both columns, and hourly maintenance needs the cache table. Keep the existing cron trigger. No new provider keys are required.

For an authorized release, check a pre-existing article, the administrator queues and the next cleanup run. Keep demo mode off for a fresh production browser. Both migrations are additive, so an application rollback can leave the added columns and table in place.

## Releasing timed moderation

Hosted verification is pending. For an authorized release, apply `0034_timed_sanctions.sql` after 0033 and before publishing the matching Worker and assets. Existing bans and suspensions remain indefinite. Reload administrator tabs before making decisions.

Verify expiry, early lifting, session revocation and the administrator toolbar on a registered team. Check that the [FACEIT reservation deadlines](ACCOUNT_PRIVACY.md#backups-and-restoration) survive recovery. Keep the existing hourly cleanup schedule.

Roll back only to a Worker that understands timed restrictions and the updated erasure trigger. Older versions can treat expired bans, team suspensions and FACEIT reservations as indefinite. If no compatible release is available, pause traffic and repair the current version.

## Releasing team rosters and history

For a separately authorized release, pause writes and take a recovery point before applying migrations 0035 through 0039 in order. Review existing unknown games, oversized rosters and duplicate memberships per game. The upgrade keeps those records. Confirm the captain and earliest members occupy starting positions, then reconcile any excess with the captains.

Migration 0038 indexes team deletion decisions and stores corrections separately from lineup snapshots. Earlier draft databases did not record which fields changed. For entries with subsequent moderator edits, the upgrade freezes the approved or published archive identity and masks both fields when neither is available. Review those entries privately before reopening. Migration 0039 adds the captain settings revision. Release the matching Worker and assets together and reload open team editors.

Verify guest visibility, hidden submissions, invitation expiry, roster locks, erasure and history in isolation first. On a database restore, follow the [recovery procedure](ACCOUNT_PRIVACY.md#backups-and-restoration), including revocation of all restored invitations.

Once the new data is in use, avoid rolling back to a version that ignores membership limits, invitation revocation, tournament locks or erasure of archived identities. Keep traffic paused while repairing an incompatible release. Local validation does not establish hosted behavior.

## Releasing linked game accounts

Hosted verification is pending. For an authorized release, apply `0040_player_game_accounts.sql` after 0039 and before publishing the matching Worker and assets. Check that the migration history includes timed sanctions at 0034. If a development database already contains the earlier game account draft, reconcile its schema and migration history before applying 0040.

Check [provider modes and verification](GAME_ACCOUNTS.md#verification), session revocation and public badges with isolated accounts. Keep provider credentials in Worker secrets. Confirm that sandbox links retain their sample labels when live credentials become available and that disconnecting FACEIT removes its live verification.

## Releasing tournament check-in and match results

Hosted verification is pending. Before a separately authorized release, pause writes, drain requests and take a recovery point. Confirm that 0040 is applied. Apply `0041_tournament_checkin_lobby.sql` followed by `0042_lobby_results.sql`. The latter rebuilds the results table to support BO5 and restores its indexes and immutability checks. Compare historical result counts and check foreign keys before publishing the matching Worker and assets.

The unmerged tournament draft used the same number as the team roster migration. If a development database already contains draft tournament tables, preserve its data and reconcile those tables and migration records before upgrading. For disposable tests, start with fresh isolated storage. Keep the existing team roster migration.

Verify [check-in and match behavior](CHECKIN_LOBBY.md) with demo mode off. Check guest visibility, evidence restrictions, a full dispute page, a multi-round draw and roster release. A rollback must retain roster locks, account erasure and result history protections. If those cannot be preserved, keep writes paused and repair the release.

## Releasing Steam linking

1. Confirm the application domain and dedicated key registration under the [Steam Web API terms](https://steamcommunity.com/dev/apiterms). Limit access to the Worker secret. Keep Steam identifiers, callback URLs, authorization responses, cookies and key values out of logs and third-party analytics. Check request and subrequest logging separately. Rotate the key if it was exposed.
2. Confirm all storage countries for the live database, replicas, recovery copies and operator backups with the provider. [D1 location hints](https://developers.cloudflare.com/d1/configuration/data-location/) are preferences. A jurisdiction applies at database creation. Check [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) and log retention independently. If the locations cannot be confirmed, leave live Steam off. Review any pre-existing records and arrange removal of data without an appropriate request before enabling the integration.
3. For an authorized release from 0042, pause old Steam writes, apply `0043_steam_consent.sql` and deploy matching code and assets. The migration clears old Steam cache entries. Existing links remain in storage but live links without current consent are hidden from public profiles and cannot refresh. Do not roll back to the manual lookup flow with a live key.
4. Configure `STEAM_STORAGE_COUNTRIES` on the Worker as a comma-separated list of verified two-letter country codes. This public disclosure does not constrain storage. Keep `STEAM_API_KEY` in Worker secrets. Confirm the displayed countries at `/privacy#steam` and in Settings. A configured key alone cannot enable new live links. A changed country list requires a fresh opt-in. Before moving data, obtain consent for the new locations or remove the affected data.
5. With an authorized, consenting test account, check cancellation, sign-in at Steam, verified ownership, public display, hidden playtime, refresh, private download, unlink and deletion. Check that the Steam callback returns to Settings without exposing provider parameters. Follow [backup and recovery guidance](ACCOUNT_PRIVACY.md#steam-accounts) on restoration.

Monitor usage across every deployment using the key. CGP's [shared request allowance](GAME_ACCOUNTS.md#steam-privacy-and-authorization) counts calls in one database. If a material violation is discovered, act promptly to correct it and notify Valve as required in section 2 of its terms. On termination, stop using the integration and remove retained Steam data, branding and links in accordance with section 11.

## Hosted administrator access

The hosted database starts without seeded accounts or administrators. Register an account through the hosted interface first. After explicitly authorizing an operator session and verifying the production configuration, find its immutable ID:

```sh
pnpm exec wrangler d1 execute cgp --remote --config .wrangler/release/wrangler.json --command "SELECT id, username, is_admin FROM users WHERE username = '<USERNAME>';"
```

Replace `<USER_ID>` with that exact ID to grant access:

```sh
pnpm exec wrangler d1 execute cgp --remote --config .wrangler/release/wrangler.json --command "UPDATE users SET is_admin = 1 WHERE id = '<USER_ID>';"
```

To revoke access, use the same command with `is_admin = 0`. Confirm the next administrator request is denied after revocation. These commands deliberately target hosting; the similarly named `pnpm db:sql` command targets local development only. Never add a role-editing API or promote users automatically.
