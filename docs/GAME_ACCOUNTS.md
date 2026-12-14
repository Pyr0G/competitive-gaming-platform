# Game accounts

CGP players can link one FACEIT, one Steam and one Riot ID account. Linked accounts appear in **Settings → Linked game accounts**. Verified accounts appear as badges on the player card and can fill in the level when a player drafts a recruitment listing.

## Providers and modes

FACEIT and Riot use the shared integration cache. Live Steam data goes directly from the Steam Web API to the verified owner's link.

| Provider | Game     | Key                                       | Live data                                                             |
| -------- | -------- | ----------------------------------------- | --------------------------------------------------------------------- |
| FACEIT   | CS2      | `FACEIT_API_KEY` or `FACEIT_DATA_API_KEY` | Player ID, nickname, FACEIT ELO and skill level from Data API v4      |
| Steam    | CS2      | `STEAM_API_KEY`                           | SteamID64, profile name and CS2 playtime when the game list is public |
| Riot     | Valorant | `RIOT_API_KEY`                            | PUUID and Riot ID from Account v1 in the selected region              |

Without a key, the adapter returns deterministic sandbox data, so the same identifier always produces the same sample stats. The settings page and the player card label sandbox data. With a key, CGP validates and caches FACEIT and Riot responses in `integration_cache` for six hours. Ordinary lookups can reuse a previous live result with its original fetch time. If there is no live result for a configured FACEIT or Riot provider, linking fails with `GAME_ACCOUNT_NOT_FOUND`. Manual synchronization requires fresh data. If a refresh fails, the previous stats and timestamp stay in place.

The Riot adapter does not read Valorant ranks, which need a separately approved production key. Live Riot accounts therefore have no rank, and sandbox accounts use a sample rank.

Keep keys in the ignored `.dev.vars` file locally or in Worker secrets when hosted. They never reach the browser.

## Steam privacy and authorization

The public policy at `/privacy#steam` explains what CGP sends, stores and publishes. The same list of storage countries appears in Settings before the player consents. The operator must independently verify every country where Steam data can be stored, including recovery copies, and configure `STEAM_STORAGE_COUNTRIES` with the corresponding comma-separated ISO two-letter codes. This setting discloses locations. It does not configure storage placement. See [release checks](DEPLOYMENT.md#releasing-steam-linking).

With the Steam key installed, missing or invalid country configuration blocks new Steam links and refreshes. Live Steam ignores the manual identifier form. Players opt in, continue to Steam and authenticate there using [Steam OpenID](https://partner.steamgames.com/doc/features/auth). CGP never handles a Steam password. After Steam confirms ownership, the Worker requests the account name and available CS2 playtime. It sends the API key in the `x-webapi-key` header and requests only game 730. No background fetches run. Public profile views read the saved snapshot. A successful manual refresh clears previously displayed hours when Steam stops reporting them. An upstream failure preserves the previous snapshot and time.

A shared D1 counter admits up to 4,000 Steam Web API calls per UTC hour. Any 24-hour window intersects at most 25 of these buckets. Failed attempts also consume the allowance. Use a dedicated key for this application and share the counter across all instances that use it.

## Verification

Only verified accounts are public. The player card shows a single FACEIT identity and falls back to the existing FACEIT connection when there is no verified live game account.

- For **FACEIT**, CGP checks the active connection for the same player ID when saving or verifying the game account. A match verifies the account immediately. A zero skill level means the level is unknown.
- **Steam** uses a session-bound request that expires after ten minutes. The Worker verifies the signed identity and callback directly with Steam, checks the session again, then saves the verified link. Older links and links with a different storage disclosure stay private and require unlinking and a fresh opt-in.
- **Riot** accounts stay unverified in live mode because CGP cannot confirm ownership.
- **Sandbox** verification is simulated only when both the stored account and the provider are in sandbox mode.

Only one CGP player can hold a verified link to the same provider account. A second claim returns `GAME_ACCOUNT_TAKEN` or the `taken` status on a live Steam callback. Sandbox and live verifications are tracked separately. When a provider key is added later, unlink the sandbox account, link the real account and complete the live verification process. The original account keeps its sandbox label and returns `GAME_ACCOUNT_RELINK_REQUIRED` on verify or sync. Removing the key makes live verification and sync unavailable without changing the saved account. Disconnecting the FACEIT sign-in link returns the matching FACEIT game account to **Not verified**.

## API

All routes use `/api`. Owner routes require a session. POST and DELETE requests also require `X-CSRF-Token` and pass the trusted-origin check. The Steam callback requires a single-use state bound to the initiating session.

| Route                                          | Behavior                                                                                                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /account/game-accounts`                   | Owner's linked accounts, storage countries and the live or sandbox mode for each provider                                                                   |
| `GET /steam/privacy`                           | Public list of disclosed storage countries                                                                                                                  |
| `POST /account/game-accounts/steam/start`      | Starts a live Steam link with explicit consent and the displayed country list                                                                               |
| `GET /account/game-accounts/steam/callback`    | Confirms Steam's response and redirects to Settings                                                                                                         |
| `POST /account/game-accounts`                  | Links or replaces a FACEIT, Riot or sandbox Steam account using `provider`, `identifier` and an optional `region` (`europe`, `americas` or `asia`) for Riot |
| `POST /account/game-accounts/:provider/verify` | Runs the provider's verification check                                                                                                                      |
| `POST /account/game-accounts/:provider/sync`   | Refreshes ELO, level, rank or playtime from the provider                                                                                                    |
| `DELETE /account/game-accounts/:provider`      | Unlinks the account                                                                                                                                         |
| `GET /players/:id/game-accounts`               | Public verified accounts without provider IDs or codes. Banned and deleted players return an empty list                                                     |

A changed link during verification or synchronization returns `GAME_ACCOUNT_CHANGED` (409). A revoked session returns `UNAUTHENTICATED` (401).

Accepted identifiers are FACEIT nicknames, sandbox Steam profile links (`https://steamcommunity.com/id/...` or `/profiles/...`), custom Steam URLs or SteamID64 values, and Riot IDs written as `name#tag`. Linking and refresh requests have per-account limits.

## Storage

Migration `0040_player_game_accounts.sql` adds `player_game_accounts`. It stores the provider, game, lookup identifier, provider account ID, display name, ELO, skill level, rank, playtime, verification state, data source and timestamps. A partial unique index allows one verified owner per provider account. A trigger removes a player's game accounts when the account is erased, and rows are removed with the user record. Migration `0043_steam_consent.sql` records the accepted disclosure on the link, adds expiring Steam requests and clears the old Steam cache. Unlinking removes the active record. [Personal data downloads](ACCOUNT_PRIVACY.md#export-and-deletion) include the owner's linked game accounts.

## Recruitment

When a player drafts a listing, CGP suggests a level only for a verified account that matches the current provider mode. Sandbox suggestions are labeled as samples. Manual changes and restored levels take priority for each game. It uses the FACEIT skill level for CS2 and maps the Valorant rank to the 1–10 listing scale. The **Verified accounts only** filter on `/recruitment` applies to the sample listings, which carry fixed verification flags until listings are stored in the database.

## Local checks

```sh
pnpm db:migrate
pnpm test tests/game-accounts.test.ts tests/steam-profile.test.ts
pnpm test:e2e tests/browser/game-accounts.spec.ts tests/browser/recruitment.spec.ts
pnpm dev
```

With keys absent, sign in, open `/settings#settings-game-accounts`, link sample identifiers such as `demo_entry`, `https://steamcommunity.com/id/demo_awper` and `Demo Duelist#EUW`, verify them, then check your player card and the listing dialog on `/recruitment`.
