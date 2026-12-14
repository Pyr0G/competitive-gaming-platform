# Local testing

## Install development tools

Install [Node.js 24 or newer](https://nodejs.org/en/download/), including npm. On Windows, use the installer option that adds Node.js to PATH. Close and reopen your terminal after installation.

In Windows PowerShell, verify Node.js and install the project's pinned pnpm version:

```powershell
node --version
npm.cmd install --global pnpm@11.25.0
pnpm.cmd --version
```

The Node.js version must be at least 24 and pnpm must report `11.25.0`. On other platforms, use `npm` and `pnpm` instead of their `.cmd` forms.

If PowerShell says `pnpm` is not recognized, install it as above and reopen the terminal. If the command is still missing, run `npm.cmd prefix --global` and check that the returned directory is included in your Windows user PATH. A package manager available inside an editor is not necessarily installed for your regular terminal.

If PowerShell blocks a `pnpm.ps1` script, use `pnpm.cmd` for the commands below; no execution-policy change is needed. Do not append a backslash to a command: it is not a PowerShell line-continuation character.

## Start CGP

Use Node.js 24 or newer and pnpm 11.25.0. Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). No Cloudflare login, remote database, or deployment is needed. Use the same hostname for every request in a session. SQLite data persists under ignored `.wrangler/` state.

Migrations do not run automatically. Run `pnpm db:migrate` after adding a migration. Preserve local data you need before changing or removing development storage. There is no automatic reset or application-user seed.

For a built local preview:

```sh
pnpm build
pnpm preview
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Preview does not publish the application.

## Account email

Local development captures the last 100 account emails in the local D1 database. No Resend credentials are required. Use only synthetic addresses. From the repository root, read the newest messages for your test player.

```sh
pnpm db:sql --command "SELECT kind, subject, body FROM local_email_outbox WHERE recipient = 'player-one@example.com' ORDER BY id DESC LIMIT 3"
```

1. Start registration with that address. Open the activation URL from the message, enter the same email address, and choose a username and password. Merely opening a link leaves the challenge available.
2. From the sign-in screen, request a password reset for the verified address. Open the recovery link, set a password, and sign in again. Other sessions should now require sign-in.
3. In account settings, enter a replacement address and the current password. Read the inbox for the replacement address and confirm it using the link. Verify the previous address received a change notice and that the new one works for email sign-in and recovery.
4. On an existing account created before email activation, sign in with the original credentials. Verify the current address or correct it in account settings. Recovery becomes available after confirmation.

Migration `0023` clears old local inbox entries that have no reliable account owner. It keeps registration mail for unregistered addresses with a matching live activation window. If a link you need for password recovery or an email change has disappeared from the local inbox, request a fresh link.

CGP exposes no application route for reading the local inbox. Messages include usable links, so keep local query output private. Browser tests use their own isolated inbox. See [account email delivery](DEPLOYMENT.md#account-email-delivery) for the Resend integration.

## Optional FACEIT linking

The app and automated tests run without credentials. For an interactive provider test, configure a FACEIT Connect client, an OAuth consent screen and a server-side Data API key. Register the exact callback URL formed from the origin you use for CGP plus `/api/account/faceit/callback`. For the default local development origin this is `http://127.0.0.1:5173/api/account/faceit/callback`. See [FACEIT account linking](https://docs.faceit.com/getting-started/authentication/oauth2/) and [Data API authentication](https://docs.faceit.com/docs/data-api/).

Set `FACEIT_CLIENT_ID`, `FACEIT_CLIENT_SECRET` and `FACEIT_DATA_API_KEY` in the ignored `.dev.vars` file next to `wrangler.local.jsonc`, then restart the dev server. The administrator dashboard reports key configuration for the optional game data helpers. These read `FACEIT_API_KEY` or `FACEIT_DATA_API_KEY`, `STEAM_API_KEY` and `RIOT_API_KEY` on the server. [Linked game accounts](GAME_ACCOUNTS.md) use sandbox data without their respective API keys. Steam tests simulate signed responses, public and private playtime and storage disclosures. Do not use production credentials or personal Steam data in local tests. Ordinary registration and profile editing work without provider credentials.

In account settings, connect a test identity you control. Check its public nickname and CS2 level from another browser, then refresh it as the owner. After a successful lookup, a linked account with no CS2 level shows “No CS2 level available.” Unlink using the current CGP password. The public level returns to “Unknown” and the original owner can authorize the same identity again immediately. A different CGP account can claim it after seven days.

## Automated checks

```sh
pnpm check
pnpm exec playwright install chromium
pnpm test:e2e
```

`pnpm check` runs TypeScript, lint, Worker integration tests, and the build. Individual commands are in the [README](../README.md#development-commands).

Tool configuration stays in the repository root. TypeScript writes its generated build cache to `node_modules/.cache/typescript/cgp.tsbuildinfo`, which is ignored with the dependencies and recreated by the checks when needed.

Integration tests run the real local Worker and password-hashing object with isolated D1 bindings. Setup resets and reapplies migrations before each test. Tests use synthetic data and do not access external services.

Chat checks cover migration from existing message history, exact unread counts during retries and concurrent reads, account-level synchronization limits across sessions, and database read work as unread history grows. Search checks include long Unicode terms, literal pattern characters, and pagination. Post and team checks cover authorization, separate request counters, update pagination, and founder rosters. Apply all local migrations before using an existing development database. `0002_chat_inbox.sql` preserves messages and read positions while initializing inbox counters, `0003_gaming_profiles.sql` gives existing accounts an empty gaming profile, `0004_home_posts.sql` and `0005_teams.sql` add home updates and teams while retaining existing accounts, and `0006_post_banners.sql` adds an optional HTTPS banner URL on posts. Migration 0007 moves levels to FACEIT, 0008 marks existing teams approved and adds icon snapshots, and 0009 adds review notices while retaining audit history. Migration 0010 adds per-administrator request IDs for review retries. Migration 0011 adds team decisions to the action log and preserves earlier entries.

The [moderation](MODERATION.md) tests cover upgrades from 0033, timed restrictions, stale confirmations and FACEIT reservations after deletion. Worker tests move deadlines into the past in isolated storage to check expiry without waiting for cleanup. Browser tests cover early lifting, audit deadlines and the separation between registered team controls and showcase actions.

Check both runtime and development dependency advisories with `pnpm audit`. An advisory-free result describes the registry data available at that time; it is not a complete security assessment.

Browser tests start their own local application at `http://127.0.0.1:5174` and populate disposable synthetic accounts in `.wrangler/e2e/`. Setup clears only that test database. They do not use or reset the normal development database. Browser installation is needed before the first run or after a Playwright version change. Keep port 5174 available; the [browser configuration](../playwright.config.ts) deliberately refuses to reuse an unrelated server.

Results apply to the tested revision and local configuration. Local tooling does not enforce hosted CPU limits or establish production quota capacity, mail delivery, restoration, or deployment correctness.

## Two-browser walkthrough

Use two browser profiles or a regular window and a private window so cookies stay separate. Use synthetic usernames and email addresses such as `player-one@example.com`; do not share real credentials or messages in evidence.

1. Create a different account in each window using the [local activation flow](#account-email). Confirm both can sign out and sign back in using username or email.
2. Check that home shows the updates panel and section shortcuts. Open Tournaments, Teams, Recruitment and Rankings from the sidebar. Create a team in one window. Use a local administrator account to approve the submission on the Teams tab. In the other signed-in window, find it by partial name and tag and confirm the founder appears as captain. Guide remains a separate preview.
3. Change English/Polish language, region, and time zone. Check labels and dates. Update username and bio, reload, and confirm persistence. Confirm that only the owner can see their email and its verification status. Set a CS2 role, availability, and spoken languages, save the gaming profile, and confirm the other window sees them as self-declared on the public profile. A sixth spoken language cannot be selected. Confirm the level is “Unknown” before linking FACEIT.
4. Search for the team by name and tag in the top search, and check the Overview and Teams results. Search for the other username in the Players category, open its profile, and start a conversation. Send messages both ways, reload, and confirm history. Check top-bar unread counts and chat notifications in the receiving window.
5. Open the receiving conversation and confirm its unread count clears. Check earlier history when enough messages exist. A failed send should retain the draft and permit retry.
6. Block the other player. Confirm sending stops in both directions, then unblock and retry. Report a received message with a synthetic reason.
7. Give a separate test account administrator access below. Review bounded report evidence, resolve the report, and confirm moderation history. Publish a synthetic update with an optional HTTPS banner image URL and verify its appearance on home in the other window. Edit the banner, clear it, and delete the update through Updates in the administrator panel. Home displays the four newest updates, and the administrator panel offers Load more when there are over 25 posts.
8. Ban the captain of the approved team for one hour and confirm their session ends and sign-in is denied. Check that the team remains discoverable with the captain shown as unavailable and omitted from the roster. Lift the ban early and confirm the audit log keeps the deadline. Sign in again as the captain. On the team profile, check that only administrators see **Admin quick actions**. Suspend the team for one day, compare the deadline with the captain's view, then restore it. The panel must not offer administrator grants or administrator-account moderation.
9. Sign in to one account in both windows. Change its password with the current password and confirm both old sessions end. Sign in with the new password and verify sign-out.
10. Repeat key flows at mobile width, with keyboard navigation, and in both languages. Check dialog focus, readable errors, long Unicode names, and messages. On a 320-pixel viewport, maximum-length update titles and team names without spaces should wrap within their cards. Open the recruitment listing preview and close it with the footer button both before filling it and with invalid inputs.
11. Open Guide below Rankings in the sidebar or mobile navigation. Check the six numbered sections and final recruitment call to action. Watch and manually select the four How it works steps, and check pause, hover/focus suspension, viewport suspension, and reduced motion. Filter tournament cards by status, open registered teams and roster dialogs, and select bracket matches. Test recruitment role, level, and availability filters, the empty state, conversation preview, and listing form preview. In the result form, try an invalid link, use the example link, and simulate a result. Confirm the winner advances and standings update only on this page. Reusing a reference must be rejected. Reset tournament examples and confirm the original bracket and statistics return. Complete a BO3 veto, switch to BO1, try auto-complete, and reset during selection. Check distinct teams, history, and map order. Repeat at narrow mobile widths, with keyboard navigation and in Polish. Only the bracket and standings may scroll horizontally at narrow widths. Reload or leave the Guide to clear examples. No preview action should create records or fetch a real match. Returning home should show the live updates feed and section shortcuts.

## Team lifecycle checks

1. After approval, open the team link in a guest window and follow the captain's public profile link back to the team. Check that the directory still requires sign-in.
2. Open recruitment, create an invitation, replace it and check that the old link fails. Preview and accept the replacement from a second account. Verify that another redemption cannot add a second player.
3. Move a member to the bench, swap positions, and try a captain-only action from the member's account. Reload both sessions. Check the profile memberships and recruitment filter, then test a transfer, departure and closure with disposable accounts.
4. Run `pnpm test tests/roster.test.ts tests/team-lifecycle.test.ts tests/lineups.test.ts` for concurrent writes, upgrades, locks, archive rollback, privacy and tournament history. Run `pnpm test:e2e roster.spec.ts team-history.spec.ts player-teams.spec.ts team-handover.spec.ts` for the related browser checks.

The [team workflow](TEAMS.md) uses real local records. The tournament history tests insert isolated synthetic events, entries and scores. Run the [tournament checks](CHECKIN_LOBBY.md#storage-and-local-checks) for registration, check-in, match reports and dispute decisions. Recruitment listings, rankings and map veto remain previews.

## Administrator access

Create a normal account first. In a terminal at the repository root, find its immutable ID:

```sh
pnpm db:sql --command "SELECT id, username, is_admin FROM users ORDER BY created_at;"
```

Replace `<USER_ID>` with the selected account's ID. Grant access:

```sh
pnpm db:sql --command "UPDATE users SET is_admin = 1 WHERE id = '<USER_ID>';"
```

Refresh the browser to show the administrator panel. Every request checks the current database flag. Revoke access with:

```sh
pnpm db:sql --command "UPDATE users SET is_admin = 0 WHERE id = '<USER_ID>';"
```

Confirm the next administrator request is denied, then refresh the interface. Scripts force local execution. There is no seeded administrator, default administrator password, public role-editing endpoint, or role-editing control.

## Troubleshooting

- A missing `node`, `npm`, or `pnpm` command is a tool installation or PATH issue. Follow [install development tools](#install-development-tools) before running application commands.
- A missing-table error usually means migrations were not applied to current storage. Run `pnpm db:migrate`; do not reset data first.
- Use `127.0.0.1` consistently. Another hostname changes the origin and cookies.
- Old sessions should fail after password changes or bans. Sign in again only when the account is eligible.
- A request-limit response requires waiting for its retry interval. Restarting the server does not clear persisted limits.
- Inspect errors using synthetic data. Never publish cookies, CSRF tokens, passwords, emails, private report evidence, or local operator details.
