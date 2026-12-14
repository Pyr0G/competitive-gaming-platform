# CGP

CGP is a Counter-Strike 2 community application built with React, TypeScript, and SQLite. Version 0.1.0 runs on Cloudflare Workers with D1 storage and a private password-hashing Durable Object. Local development uses the same runtime interfaces with isolated local storage. See [deployment status](docs/DEPLOYMENT.md) for hosted checks and their limits.

## Available features

- A responsive shell with shared styling, a sidebar, player and team search, message notifications, chat, language controls, and account access.
- Email-activated registration, username-or-email sign-in, sign-out, public profiles, profile editing, password recovery, verified email changes, and language, region, and time-zone preferences.
- Public gaming profiles show the player's role, availability, and spoken languages. Players can optionally link a FACEIT account to display its nickname and provider-reported CS2 level. Unlinked profiles show “Unknown.”
- A home feed showing up to four recent administrator updates with a tag (update, tournament, patch, or announcement), a generated cover style, and optional HTTPS banner images. Labeled sample stories appear in demo mode. Published updates stay available at their article links until deleted.
- [Teams and rosters](docs/TEAMS.md) for CS2 and Valorant, with captain settings, reviewed icons, single-use invitations, starter and substitute positions, recruitment filters, captain handover and permanent closure.
- [Tournament check-in and match lobbies](docs/CHECKIN_LOBBY.md) with registration, waitlists, captain reports, single-elimination advancement and administrator dispute decisions. Demo mode adds sample events, recruitment and standings.
- Private one-to-one text conversations, unread counts, message history, blocking, and message reporting.
- Password-confirmed personal data downloads and account deletion, with a private request form for people who cannot sign in. See [account privacy](docs/ACCOUNT_PRIVACY.md) for retention, team handover and recovery handling.
- Account settings at `/settings` with side navigation for profile, linked game accounts, security and email, and notification preferences. `/account` opens the same page, and `/profile` opens the signed-in player's card.
- Public player cards link all visible current memberships. Team and player pages show recorded tournament lineups and confirmed results separately from demo matches.
- A match result card generator on sample match pages. Players can download or copy a 1200×630 PNG labeled as a sample. These browser-only matches have no public share link.
- A demo data switch in the preview toolbar and the administrator command center. When it is off, sample tournaments, rankings, showcase teams, sample matches and sample stories are hidden and pages show empty states with next steps.
- An administrator panel with account, report, team and update counts, provider key configuration status, and a demo data switch. Administrators can search users, manage bans, review and resolve reports, inspect moderation history and publish updates. The editor previews cover artwork locally and loads a remote banner only on request. Administrator access is assigned only through direct database changes.
- [Player bans and team suspensions](docs/MODERATION.md#player-bans-and-team-suspensions) can last one hour, one day, seven days, 30 days or indefinitely. Administrators can moderate registered teams directly from their profiles. Showcase actions stay in the browser.
- Shared English and Polish copy, English fallback, and locale-aware dates and numbers.
- A public Guide at `/guide`, below Rankings in the sidebar, with six numbered sections: How it works, Tournaments, Recruitment, Tournament bracket and results, Rankings, and Map veto, followed by a recruitment call to action. It includes a four-step animated tutorial, tournament status filters and sample countdowns, recruitment filters and form previews, registered-team rosters, match details, simulated result checks that update the sample bracket and eight-team standings, and BO1/BO3 veto with auto-complete and reset. Examples stay in page memory and reset on leaving or reloading the Guide. They do not create records, import real results, or contact external services. Tutorial playback pauses on hover, focus, hidden tabs, or leaving the viewport, and respects reduced-motion preferences.

Anyone can open an approved, unsuspended team page. Sign in to search the directory, use an invitation or manage your team. You can play for one team per game. Each team has five starter places and two substitute places, including the captain. Invitation codes and links work once within seven days. The recruitment listing and ranking pages still show previews. The CGP logo returns to home, and the shared footer provides Tournaments, Teams, Recruitment, Rankings, Guide, search and language controls. General search supports players by username and teams by name or tag, with tournament search planned for later. The team directory also supports name and tag filtering. The notification menu shows unread conversations. Captains receive [official team alerts](docs/MODERATION.md) in a separate banner. Attachments are planned separately.

## Run locally

Install Node.js 24 or newer, including npm, and pnpm 11.25.0 in your normal terminal. Tools bundled with an editor do not necessarily exist in a separate PowerShell window. See [install development tools](docs/LOCAL_TESTING.md#install-development-tools) for first-time setup and missing-command errors.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Demo data is on by default in development and off in production builds. Set `VITE_DEFAULT_DEMO_MODE=true` or `false` before building to change the default. Each browser remembers its own switch position. The server binds to the loopback interface. These commands do not require a Cloudflare account, login, remote database, or deployment. Use the same hostname throughout a browser session.

SQLite data persists under ignored `.wrangler/` state. Migrations are explicit; starting the server does not initialize, reset, or populate the database. Do not commit database files, credentials, or session data.

Register with a synthetic email address and open the activation link in the [local test inbox](docs/LOCAL_TESTING.md#account-email). Enter the address you used, then choose a username and password to finish. Existing players can sign in as usual and verify or correct their private address in account settings. Password recovery becomes available once the address is verified.

Usernames accept 3-24 Unicode code points, starting with a letter or number and followed by letters, combining marks, numbers, underscores, dots, or hyphens. Usernames are normalized for uniqueness. Passwords accept 8-128 Unicode code points, including spaces, without composition requirements or silent trimming. Escape dismisses the sign-in or registration page and returns to home; an open dialog closes first.

See [local testing](docs/LOCAL_TESTING.md) for a two-browser walkthrough and administrator setup. To enable the optional Connect FACEIT button, follow the [FACEIT setup instructions](docs/LOCAL_TESTING.md#optional-faceit-linking).

## Development commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Run the local interface and API at port 5173 |
| `pnpm db:migrate` | Apply local D1 migrations |
| `pnpm db:sql --command "SELECT id, username FROM users;"` | Query the local database |
| `pnpm typecheck` | Check TypeScript |
| `pnpm lint` | Check application, API, shared types, and tests |
| `pnpm test` | Run isolated Worker and SQLite integration tests |
| `pnpm test:e2e` | Run isolated browser tests |
| `pnpm build` | Type-check and build the application |
| `pnpm preview` | Preview the built application locally at port 4173 |
| `pnpm check` | Run type checking, lint, integration tests, and the build |

Run `pnpm exec playwright install chromium` before the first browser test. Browser installation downloads a test browser; it does not configure hosting. Build before running preview. See [local testing](docs/LOCAL_TESTING.md) for test isolation and verification limits.

## Repository layout

```text
src/main.tsx         React entry point
src/app/             Application state, providers, and shell
src/features/        Accounts, administration, chat, Guide, players, and search
src/components/      Shared interface controls
src/lib/             Shared API client
src/i18n/            English/Polish catalogs and locale formatting
src/styles/          Centralized CSS, design tokens, and fonts
public/              Brand and Guide images, fonts, flags, and redistribution notices
worker/              API, authentication, moderation, chat, and password hashing
shared/              Public TypeScript contracts
migrations/          Versioned application SQL migrations
tests/               Local API and browser checks
docs/                Architecture, local testing, and deployment guidance
wrangler.local.jsonc Local runtime and storage bindings
```

## Project guidance

- [Architecture and data boundaries](docs/ARCHITECTURE.md)
- [Local testing and administrator setup](docs/LOCAL_TESTING.md)
- [Feature roadmap and task dependencies](docs/TODO.md)
- [Contribution rules](CONTRIBUTING.md)
- [Deployment status](docs/DEPLOYMENT.md)
- [Security policy](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md)

Use portable setup instructions and synthetic examples in public content. Keep private infrastructure, account identifiers, credentials, and personal data outside the repository and shared evidence.
