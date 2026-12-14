# Competition interface

CGP shows [stored tournament check-ins and match lobbies](CHECKIN_LOBBY.md) with demo mode on or off. This page describes the separate browser-generated competition previews available in demo mode.

## Sample views

- `/tournaments`: featured live event, status and game filters, tournament cards and an upcoming schedule.
- `/tournaments/:id`: overview, interactive bracket or group table, participating teams and matches grouped by state.
- `/matches/:id`: a labeled sample scoreboard, series format, per-map results and both rosters.
- `/rankings`: global or per-tournament table with search, game filter, sorting, rating sparklines and position movement.
- `/recruitment`: guests can draft a listing before signing in. Administrators can filter sample listings, sort them by match score using a preferred rank, and save them in the browser.

## Deterministic engine

The sample calculations in `src/features/competition/` run locally. Tournament and match pages check the API for a stored record before displaying a sample.

- `bracket.ts` builds a single-elimination bracket from a fixed draw or rating-based seeds. In round robin, each pair meets once and a team plays at most once per round. An odd field gives one team a bye each round.
- The ticker, tournament pages and scoreboards use the same match IDs, opponents, scores and status. Match URLs use the form `tournamentId~rN~mM`.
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

A full bracket editor and server-side rankings remain future work.
