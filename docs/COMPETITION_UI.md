# Competition interface

This page describes the tournament, match, ranking and recruitment views that are working in the local preview. All data is synthetic and generated in the browser. No tournament, match or ranking API exists yet.

## Views

- `/tournaments`: featured live event, status and game filters, tournament cards and an upcoming schedule.
- `/tournaments/:id`: overview, interactive bracket or group table, participating teams and matches grouped by state.
- `/matches/:id`: scoreboard, per-map results and both rosters.
- `/rankings`: global or per-tournament table with search, game filter, sorting, rating sparklines and position movement.
- `/recruitment`: guests can draft a listing before signing in. Administrators can filter sample listings, sort them by match score using a preferred rank, and save them in the browser.

## Deterministic engine

The logic lives in `src/features/competition/` and has no network access.

- `bracket.ts` seeds teams by rating, builds a single-elimination bracket with byes or a round-robin table, and resolves winners with a rating-based decision seeded by a hash of the match id.
- `matches.ts` turns a match id of the form `tournamentId~rN~mM` into a view with map results.
- `lfg.ts` scores a listing against the chosen game, role, rank and kind. The score is capped at 100.
- `trend.ts` produces rating series and movement for the sparklines.

Unit tests for these modules are in `tests/competition.test.ts`.

## Interaction

- Hover or pin a team in the bracket to highlight its path and dim other matches.
- The bracket scrolls horizontally on narrow screens.
- Saved listings are kept in local browser storage and are not sent to the server.

## Extension slots

The pack registers routes through `src/features/extensions/competition.tsx`, adds copy to `src/i18n/ext-competition.ts` and styles to `src/styles/ext-competition.css`. English is the fallback for every key.

## Not implemented

Real match reporting, registration processing, bracket editing and server-side rankings are future work.
