# Game accounts

CGP players can link one FACEIT, one Steam and one Riot ID account. Linked accounts appear in **Settings → Linked game accounts**. Verified accounts appear as badges on the player card and can fill in the level when a player drafts a recruitment listing.

## Providers and modes

Each provider adapter lives in `worker/game-account-providers.ts` and uses the shared integration cache from `worker/integrations.ts`.

| Provider | Game     | Key                                       | Live data                                                             |
| -------- | -------- | ----------------------------------------- | --------------------------------------------------------------------- |
| FACEIT   | CS2      | `FACEIT_API_KEY` or `FACEIT_DATA_API_KEY` | Player ID, nickname, FACEIT ELO and skill level from Data API v4      |
| Steam    | CS2      | `STEAM_API_KEY`                           | SteamID64, profile name and CS2 playtime when the game list is public |
| Riot     | Valorant | `RIOT_API_KEY`                            | PUUID and Riot ID from Account v1 in the selected region              |

Without a key, the adapter returns deterministic sandbox data, so the same identifier always produces the same sample stats. The settings page and the player card label sandbox data. With a key, CGP calls the provider, validates the response and caches it in `integration_cache` for six hours. If a provider fails, CGP keeps serving the last live response. When a key is configured but the provider cannot confirm an identifier, linking fails with `GAME_ACCOUNT_NOT_FOUND` instead of storing sandbox data.

The Riot adapter does not read Valorant ranks, which need a separately approved production key. Live Riot accounts therefore have no rank, and sandbox accounts use a sample rank.

Keep keys in the ignored `.dev.vars` file locally or in Worker secrets when hosted. They never reach the browser.

## Verification

Linked accounts start as **Not verified**. Only verified accounts are public.

- **FACEIT:** the account is verified when it matches the FACEIT identity the player connected through the existing FACEIT sign-in flow in the same settings section.
- **Steam:** the player adds the verification code shown in settings, such as `CGP-1A2B3C`, to the Steam profile name and presses **Verify**. CGP reads the profile name again. The code can be removed afterwards.
- **Riot:** CGP cannot check ownership of a Riot ID, so live Riot accounts stay unverified.
- **Sandbox:** without a key, **Verify** succeeds without contacting the provider so the flow can be demonstrated locally.

Only one CGP player can hold a verified link to the same provider account. A second claim returns `GAME_ACCOUNT_TAKEN`. Sandbox and live verifications are tracked separately. When a provider key is added later, a sandbox-verified account must sync and pass the live check again; until it syncs, verification returns `GAME_ACCOUNT_SYNC_REQUIRED`. Disconnecting the FACEIT sign-in link returns the matching FACEIT game account to **Not verified**.

## API

All routes use `/api`. Owner routes require a session; writes also require `X-CSRF-Token` and pass the trusted-origin check.

| Route                                          | Behavior                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /account/game-accounts`                   | Owner's linked accounts, verification codes and the live or sandbox mode for each provider                                                         |
| `POST /account/game-accounts`                  | Links or replaces an account. Body: `provider` (`faceit`, `steam` or `riot`), `identifier`, and `region` (`europe`, `americas` or `asia`) for Riot |
| `POST /account/game-accounts/:provider/verify` | Runs the provider's verification check                                                                                                             |
| `POST /account/game-accounts/:provider/sync`   | Refreshes ELO, level, rank or playtime from the provider                                                                                           |
| `DELETE /account/game-accounts/:provider`      | Unlinks the account                                                                                                                                |
| `GET /players/:id/game-accounts`               | Public verified accounts without provider IDs or codes. Banned and deleted players return an empty list                                            |

Accepted identifiers are FACEIT nicknames, Steam profile links (`https://steamcommunity.com/id/...` or `/profiles/...`), custom Steam URLs or SteamID64 values, and Riot IDs written as `name#tag`. Every route has a per-account or per-client request limit.

## Storage

Migration `0034_player_game_accounts.sql` adds `player_game_accounts`. It stores the provider, game, lookup identifier, provider account ID, display name, ELO, skill level, rank, playtime, verification state, data source and timestamps. A partial unique index allows one verified owner per provider account. A trigger removes a player's game accounts when the account is erased, and rows are removed with the user record. Game accounts are not yet included in the personal data download.

## Recruitment

When a player creates a listing, CGP fills in the level from a verified account for the chosen game. It uses the FACEIT skill level for CS2 and maps the Valorant rank to the 1–10 listing scale. The **Verified accounts only** filter on `/recruitment` applies to the sample listings, which carry fixed verification flags until listings are stored in the database.

## Local checks

```sh
pnpm db:migrate
pnpm test tests/game-accounts.test.ts
pnpm dev
```

Sign in, open `/settings#settings-game-accounts`, link sample identifiers such as `demo_entry`, `https://steamcommunity.com/id/demo_awper` and `Demo Duelist#EUW`, verify them, then check your player card and the listing dialog on `/recruitment`.
