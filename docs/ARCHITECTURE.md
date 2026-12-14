# CGP architecture

## Runtime and source boundaries

CGP consists of a React and TypeScript interface, a Hono Worker API, and SQLite application data through D1. Vite and the Cloudflare plugin run the interface and API on one local origin. Version 0.1.0 is also deployed using hosted Workers, D1, and the private hashing Durable Object. Local and hosted bindings are separate; production configuration is maintained outside version control.

| Area | Responsibility |
| --- | --- |
| `src/main.tsx` | React entry point |
| `src/app/` | Application shell, session and chat providers, shared contexts |
| `src/features/` | Accounts, administration, chat, Guide, public players, and search |
| `src/components/` | Reusable interface controls |
| `src/lib/` | Shared API client |
| `src/i18n/` | English and Polish catalogs, preferences, and locale formatting |
| `src/styles/` | Centralized CSS, fonts, design tokens, and responsive layouts |
| `worker/` | Validation, authentication, authorization, accounts, search, chat, reports, moderation, and password hashing |
| `shared/contracts.ts` | Public response types shared by the interface and API |
| `migrations/` | Explicit, versioned SQLite schema changes |
| `wrangler.local.jsonc` | Local Worker, D1, assets, and private Durable Object bindings |

Shared CSS defines colors, fonts, spacing, surfaces, controls, and responsive layouts. Application copy and accessible labels use shared English and Polish catalogs with English fallback. Language, region, and time zone are distinct preferences; dates and numbers use `Intl` formatting. Timestamps are stored in UTC.

Language and region controls show bundled SVG flags with text labels. The shared picker supports keyboard navigation, type-ahead selection, and native popover dismissal. Flags are served locally from `public/flags/`, with the [flag-icons redistribution notice](../public/flags/LICENSE.txt). No external flag service is used. Time-zone selection remains a native browser control.

The public `/guide` route presents six numbered sections using React components in `src/features/guide/`, shared styles in `src/styles/guide.css`, and English/Polish catalogs. Sample rosters, schedules, brackets, standings, and maps are separate from account, search, and chat records. A strictly validated FACEIT-shaped link triggers a bounded, cancellable simulation: the example score, winner, bracket, and standings update only in page memory. No URL is fetched and no result is saved. Listing and conversation dialogs are previews, while the final account link opens the real account flow. Leaving or reloading the Guide clears sample changes.

The How it works tutorial cycles through four example screens every seven seconds while visible, with pause controls, hover/focus suspension, and reduced-motion support. Sample countdowns pause outside the viewport and in hidden tabs. Veto auto-complete and result checks have bounded timers that are cancelled on reset, navigation, or unmount.

Demo data mode is a browser preference stored in local storage. Its default comes from `VITE_DEFAULT_DEMO_MODE` and otherwise follows development mode. It controls only client-side sample content: showcase teams, tournaments, rankings, matches, stories and player match history. Records stored in D1 are always shown. Match result cards are drawn on a canvas in the browser from the displayed match. The preview uses a data URL because the content security policy does not allow `blob:` images.

CGP stores its logos and favicon in `public/brand/` and four card images in `public/guide/`. The shared `BrandLogo` component selects the wordmark, compact mark, or full logo. Sizing stays in centralized CSS.

## Authentication and private data

New players request an activation link by email. Opening the link displays a registration form. The player enters their email address again to confirm which mailbox the link belongs to. Submitting the matching address and credentials consumes the challenge, creates the verified account, and issues a session. The API validates Unicode usernames, normalizes uniqueness keys, and validates preferences. Accounts created before migration 0017 keep their credentials, sessions and permissions. They start with an unverified email address and can enroll in recovery from account settings.

Each action uses a random single-use token. D1 stores its digest with its purpose and expiry. Activation links last 24 hours, recovery links 15 minutes, and email confirmations 30 minutes. The Worker builds links from its configured origin or the loopback origin during local development. The browser receives the token in the URL fragment and submits it in the request body after user interaction.

Recovery sends mail only to a verified account address. Activation and recovery requests return the same acknowledgment for eligible and ineligible addresses. A completed password reset revokes all sessions and outstanding account challenges. Checking or changing an address requires the current password and an active session. The current address stays in effect until the player confirms the new one. Changing a verified address sends a notice to the previous address and revokes other sessions.

The local Worker captures messages in an operator-readable D1 inbox. Hosted-mode delivery uses Resend's HTTPS API and a private Worker secret. See [local account email](LOCAL_TESTING.md#account-email) and [hosted email configuration](DEPLOYMENT.md#account-email-delivery).

The private `PasswordHasher` Durable Object uses native `node:crypto` scrypt with a random salt and fixed parameters: `N=16384`, `r=8`, `p=5`, a 32-byte output, and a 32 MiB memory ceiling. This matches an [OWASP scrypt configuration](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) and avoids a separate hashing dependency. The object uses the SQLite storage class for Free-plan compatibility and does not persist application records. D1 stores password hashes and parameters.

Sessions use random tokens in HttpOnly, SameSite cookies. D1 stores token hashes, CSRF tokens, owners, and expiry timestamps. Sessions expire after seven days; issuance removes a bounded number of expired sessions and caps an account at 20 sessions. Logout revokes the current session. Password changes recheck the current password and revoke all sessions. Bans revoke target sessions. Each authenticated request reads current account and administrator status from SQLite.

All writes require the trusted same origin. Authenticated writes also require the session's CSRF token. The API validates JSON shape and body size, uses prepared SQL, limits sensitive requests in SQLite, and returns stable error codes without database errors or stack traces. Production cookies are Secure; HTTP cookies require explicit loopback development. Production fails closed without a trusted HTTPS origin.

Public player summaries contain ID, username, bio, and join date. The public profile adds gaming details and the current FACEIT profile when linked. The account response includes these fields together with the owner's email, language, locale, time zone, administrator flag, and availability of FACEIT linking.

Players declare their CS2 role (entry, support, AWPer, IGL, or flex), availability periods, and up to five spoken languages. Only the owner edits these fields. Allowed values are shared in `shared/contracts.ts`, validated by the API, and constrained by SQLite checks. Spoken languages are independent of the interface language.

An authenticated player can connect one FACEIT account through the authorization code flow with PKCE. The Worker ties a one-use authorization request to the initiating CGP session, exchanges the code on the server and obtains the immutable player ID from FACEIT. The Data API supplies the public nickname and CS2 skill level for that ID. A successful authorization can establish ownership even when the player has no CS2 level. Unlinked profiles show “Unknown.” A linked player with no recorded CS2 level sees “No CS2 level available” after a successful lookup. Migration 0007 removes the previous manual level from existing accounts.

CGP refreshes FACEIT data on linking, on owner request and when a visitor opens a public profile with data at least 24 hours old. Failed lookups retain the last successful values and their timestamp. The public profile distinguishes stale values from data that has never been available. Unlinking requires the current CGP password and removes the public association immediately. The same owner can reconnect immediately with fresh FACEIT approval. Another owner must wait seven days after unlinking. An active link stays reserved during a CGP ban.

Each period of ownership has a separate persistent record with the CGP account, immutable FACEIT player ID, and link and unlink times. Future tournament registration must snapshot the identity at registration or reference that specific ownership record. Public responses expose only the current profile data. Link history and provider credentials stay private.

Signed-in player and team searches use bound literal substring queries on normalized usernames, team names and tags. Queries accept 2–64 Unicode code points and use `instr` to avoid D1's small `LIKE` pattern limit. General search returns up to 20 players and 20 teams with independent pagination cursors (`nextCursor` for players and `nextTeamCursor` for teams). Supply the corresponding `category` and `cursor` to load more. Existing requests with a cursor and no category continue to page players. The team directory uses the same filtered team query. Search results include approved, unsuspended team summaries and are ordered by creation date and immutable ID. Banned accounts are excluded from visible rosters and member counts. Otherwise visible teams remain accessible with `captainId` and `captainUsername` set to `null` while their captain is banned. Membership and captain assignments stay in D1 so an unban restores visibility. Team detail reads the summary and roster within one D1 batch.

Team submissions can specify `game` as `cs2` or `valorant`. The Worker saves it in D1 and returns it in team summaries and details. A legacy team without a recorded game returns `null`. Omitting the game on resubmission preserves the stored value. The private moderation queue includes the assigned captain, including a banned captain. Approval and rejection require the reviewed `captainId`, name, tag, game and icon. A captaincy transfer invalidates an open review and the queue refreshes after a conflict. Moderators with a tab open from before this change must reload the application to submit a decision. The team directory accepts an optional `game` query parameter and applies it before pagination. The `recruiting=true` filter requires a public team with an available captain, an unlocked roster, open recruitment and free places. See [teams and rosters](TEAMS.md) for invitation, membership, closure and lineup rules.

## Chat and moderation

Account lifecycle routes check the current password and session. The deletion transaction revokes credentials, removes team membership and FACEIT links, and immediately hides affected chat content. The scheduled Worker scrubs message storage in batches and purges unreferenced account records after the recovery window. Private intake and case retention are described in [account privacy](ACCOUNT_PRIVACY.md).

One conversation exists per unordered pair of different players. Every conversation read and write checks participation. Text messages have a 2,000-character limit and render as text. A client-generated identifier makes retries idempotent within a conversation and sender. Earlier history is paginated; read positions and unread counts persist.

Blocking prevents sending in both directions. A player may report a received message from their own conversation. A report captures that message and up to five preceding messages. Authorized administrators can review this bounded evidence; no administrator endpoint browses arbitrary chat history. Messages are stored as server-readable text; chat is not end-to-end encrypted.

A review notice includes a client-generated UUID (`requestId`), a UTC meeting time (`meetingAt`), and the moderator’s `message`. A D1 batch checks the active administrator session, target eligibility and bilateral chat blocks, then records the review, sends the message and writes its audit entry. An administrator retrying the same submission with the same UUID receives the original review ID. Reusing the UUID with a different target, time or message returns HTTP 409. The notice uses the recipient’s language and locale, displays the meeting time in UTC, and preserves the moderator’s text.

The administrator API searches users, bans or unbans non-administrator accounts, reviews and resolves reports, and lists moderation actions. It rejects self-moderation and protects administrator accounts from the moderation interface. The action log records the actor, target, action and time, together with the reason or notice for player and report actions. Approving or rejecting a team commits the status change and its audit entry together. Each entry retains the team ID and the name and tag the administrator reviewed, including after the captain resubmits. Administrator grants and revocations require direct database interaction: [local SQL](LOCAL_TESTING.md#administrator-access) for development or the explicit hosted operator workflow in [deployment guidance](DEPLOYMENT.md#hosted-administrator-access).

Migration 0034 adds [timed bans and suspensions](MODERATION.md#player-bans-and-team-suspensions). The SQLite views `user_access`, `unbanned_users`, `banned_users` and `current_team_moderation` evaluate UTC deadlines at query time. Expiry needs no scheduled job. It preserves the recorded decision and leaves revoked sessions invalid. Explicit changes check the current restriction and administrator session in the write and commit the audit entry in the same D1 batch.

For registered team profiles, `GET /api/teams/:id` adds `adminModeration` only after checking administrator access in the database. The profile toolbar uses the same moderation endpoints as the central dashboard. Showcase controls operate on local preview data.

Chat synchronization uses non-overlapping polling, pauses when the document is hidden, and backs off after failures. The same synchronization request also checks for pending captain alerts. The notification menu pages through unread conversations independently of the 100 most recent threads. Captains see official team alerts in a separate banner. Inbox and history responses are bounded. Traffic and row-read usage need verification against future hosted quotas.

Synchronization has a persistent per-account request limit. Indexed inbox state supplies the latest 100 conversations plus an explicitly selected conversation; exact unread totals are read from maintained counters rather than rescanning message history. Migration `0002_chat_inbox.sql` backfills existing conversations and read positions. SQLite triggers update inbox state and account totals in the same transaction as a message insert or advancing read position. Message retries do not increment counts again, and older read positions cannot decrement them again. A read-position advance counts only the newly acknowledged range. Direct manual edits to message history or derived counters require a separate data-maintenance procedure; application workflows do not delete messages.

## API overview

All endpoints use `/api`. Shared response types live in `shared/contracts.ts`; failures have the shape `{ "error": { "code": "INVALID_INPUT" } }`. Public endpoints do not require a session. Protected endpoints require the session cookie; protected writes also require `X-CSRF-Token`.

| Area | Routes and behavior |
| --- | --- |
| Health | `GET /health` checks schema access |
| Authentication | `GET /auth/me`; `POST /auth/register/request`, `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/recovery/request`, and `/auth/recovery/confirm` |
| Account | `PATCH /account`, `PUT` or `PATCH /account/gaming`, and `POST /account/password`, `/account/email/request`, and `/account/email/confirm` |
| FACEIT | Authenticated `POST /account/faceit/link` starts authorization. `GET /account/faceit/callback` completes it in the initiating session. Owners can refresh with `POST /account/faceit/refresh`. `POST /account/faceit/unlink` requires the current password and the owner-only `linkId` for the confirmed ownership period. A stale confirmation returns HTTP 409. |
| Players | `GET /players/:id`; `GET /players/:id/teams` pages through visible memberships, 20 per page, captaincies first. `GET /players/:id/history` reads recorded tournament participation |
| Search | Authenticated `GET /search?q=...` returns players and teams. Use `category=players` or `category=teams` with the corresponding cursor to load more. |
| Conversations | `POST /conversations`, `GET /sync`, `GET /conversations/unread`, `GET` and `POST /conversations/:id/messages`, and `POST /conversations/:id/read`. For older unread conversations, pass `nextBefore` as the `before` query parameter. |
| Safety | `PUT` and `DELETE /blocks/:playerId`; `POST /reports` |
| Posts | `GET /posts` returns the four newest updates. `GET /posts/:id` retrieves a published update by its immutable ID, including older updates, and returns 404 for a missing update. Both public reads share a per-reader request limit. Administrator `GET /admin/posts?cursor=...` returns up to 25 updates per page. `POST /admin/posts` creates an update and `PATCH` or `DELETE /admin/posts/:id` manages it. Create and update accept optional `bannerUrl` (HTTPS image link or empty), `tag` (`update`, `tournament`, `patch` or `announcement`) and `cover` (a fixed cover style name). |
| Teams | Public `GET /teams/:id` and `GET /teams/:id/history` respect moderation. The signed-in directory, invitation and roster mutations are listed in the [team API](TEAMS.md#api) |
| Administration | `GET /admin/users`, `/admin/reports`, `/admin/actions`; `POST /admin/users/:id/ban`, `/admin/users/:id/unban`, `/admin/reports/:id/resolve`, `/admin/users/:id/review`. `GET /admin/overview` returns dashboard counts and integration modes. Use `GET /admin/teams/pending` and `POST /admin/teams/:id/approve` or `/admin/teams/:id/reject` for team submissions. |

Activation and recovery requests accept `email` and an optional `language`. Registration completion accepts the activation `token`, `email`, `username`, `password`, `passwordConfirmation`, and optional `language`, `locale`, and `timeZone`. The submitted address must match the email on the token. Recovery confirmation takes the recovery token, password and confirmation. An authenticated address request takes `email` and `currentPassword`. The confirmation takes the email token and checks the session that originally authorized the request. Sign-in accepts `identifier` and `password`. Authentication results contain `account` and `csrfToken`. Anonymous requests return both as `null`. Account updates accept username, bio and formatting preferences. A patch updates only the fields supplied. Gaming profile changes can patch individual fields or replace the profile with a PUT containing `role`, `availability` and `languages`. The role may be `null`, and both lists may be empty.

## Persistence and verification

D1 holds users and their gaming profiles, home posts, teams and memberships, sessions, request counters, conversations, messages, read positions, blocks, reports, and moderation actions. Home posts are public administrator updates, ordered by creation date and immutable ID, and may include an optional HTTPS banner image URL. Administrators can page through the full history. Teams have immutable IDs, unique names and tags, and make the founder captain. Post mutations require current administrator status, and team creation requires an active account. Both check session validity in the D1 write. Team creation and founder membership are written in one batch. A new or resubmitted team starts pending. Approval publishes the stored icon and roster unless the team is suspended. The captain can edit a rejected submission under the same team ID. Public post, team, membership and history reads use separate request counters. Migrations 0035–0037 store roster positions, invitation digests, registration snapshots, tournament results and archives. The tournament registration, result submission, recruitment listing and ranking workflows remain future work. SQL constraints enforce uniqueness and support application workflows. Migrations are explicit, and startup does not create schemas or seed accounts.

The administrator dashboard counts approved teams with no moderation restrictions as active. Its pending count excludes submissions without a captain. Both totals open the corresponding filtered list. The post editor previews local artwork as the administrator types. Loading an external banner requires a separate action for each edited URL. Saving publishes the URL.

`worker/integrations.ts` caches FACEIT, Steam and Riot profile lookups for [linked game accounts](GAME_ACCOUNTS.md). Migration 0040 stores links and enforces a single verified owner per provider account and source. Manual synchronization requires a fresh lookup. Steam verification checks the current profile directly, and live FACEIT verification checks ownership in the same D1 write. The dashboard reports whether each server-side key is configured. It does not check provider availability. Existing FACEIT account linking uses its own client and cache.

Without a key the helper returns labeled sandbox data without reading or writing D1. With a key it caches validated responses in `integration_cache` (migration 0033). A provider failure delays automatic retries for five minutes and preserves the original timestamp of any previous live result. With no live result, the helper caches a labeled fallback for five minutes. Scheduled maintenance removes up to 500 rows that expired more than seven days ago per run.

Wrangler persists SQLite state under ignored `.wrangler/`. Integration tests reset and migrate isolated bindings. Browser tests use synthetic accounts and separate local storage. Neither suite accesses a hosted database. See [local testing](LOCAL_TESTING.md) and [deployment status](DEPLOYMENT.md) for commands and verification limits.
