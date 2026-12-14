# Tournament check-in and match lobbies

Open **Tournaments** to find active events. These events and their match links work with demo mode off. If a stored event or lobby has the same ID as a sample, CGP shows the stored record. The Guide and sample matches do not create entries or results.

## Organizing a tournament

1. An administrator enters a new tournament ID on `/tournaments`. Use 2 to 48 lowercase letters, digits or hyphens, beginning with a letter or digit. The ID appears in public links.
2. Select CS2 or Valorant, single elimination or round robin, and 2 to 64 places. Open the 30-minute check-in now or schedule it in the displayed time zone. Settings can change only before the deadline and while there are no registrations. Use a new ID for a new event.
3. Captains register an approved, unsuspended team in the event's game. It needs five eligible starters and up to two substitutes. The captain can occupy either position. A player can represent only one team in an event. Every registration locks the roster, including waitlisted registrations. A captain can withdraw before closing to release that lock.
4. Captains must check in during the window, including on the waitlist. Up to 200 teams can register across both lists. A withdrawal promotes the first eligible waitlisted team. An administrator may close the window early.
5. The first check-in state read or registration action after the deadline finalizes the event if needed. No-shows and ineligible teams lose their places. Checked-in eligible waitlisted teams fill vacancies in queue order. CGP saves [lineup snapshots](TEAMS.md#closure-and-tournament-history) for the final field and releases other locks.
6. Open each match from the event page and assign checked-in teams. When all lobbies are verified, complete the tournament to release its locks. Cancellation also releases locks, removes outstanding cases from the open queue and excludes the event from public lineup history. Neither action reopens registration.

## Matches and disputes

Match IDs use the tournament ID, round and position, such as `summer-cup~r1~m1`. Administrators select the draw and BO1, BO3 or BO5. Saving an open lobby clears prior reports and provider comparisons.

In single elimination, CGP uses the next power of two covering the configured places. Setting up a match creates its path to the final. For a bye, place the team directly in a later position with no feeder. The server reserves slots for feeder winners. In round robin, organizers assign the pairings for each round and winners stay out of subsequent assignments.

Once both teams are present, captains can submit a complete series score and an optional HTTPS screenshot link. Matching reports confirm the result. A mismatch opens a dispute. A captain can also open a dispute directly with a reason and optional evidence. An open dispute blocks captain verification.

Administrators use **Admin > Match disputes** to review cases and submit a score and decision note. Confirmation records team and player history and advances the winner in a single transaction. If a destination is unavailable, the result and the action that would confirm it roll back together.

Public lobbies show visible teams and confirmed scores. Active captains can compare both reports. Screenshot links and manual dispute details are visible only to the submitting captain during play and administrators. Decision notes are administrator-only. Use synthetic evidence for local tests.

### FACEIT comparison

An administrator can set a FACEIT match ID for a CS2 lobby. Captains and administrators can request a comparison. The Worker uses a configured FACEIT API key and a two-minute integration cache. Faction 1 corresponds to team A and faction 2 to team B. The organizer must check that the match and sides correspond. CGP does not verify roster ownership or prevent reuse of provider match IDs.

If the live provider fails, a previously cached live result can be shown. Without a key or usable live data, the request returns HTTP 503. Scores are entered manually. A comparison cannot submit or verify a result.

## API

Paths below use the `/api` prefix. Writes require an active session, a trusted origin and a CSRF token.

| Route                                           | Access                   | Behavior                                                                                                                                  |
| ----------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /tournaments/checkins`                     | Public                   | Up to 100 active event IDs                                                                                                                |
| `GET /tournaments/:id/checkin`                  | Public                   | Window, visible registrations, up to 256 recent match IDs, viewer's eligible teams and server time                                        |
| `PUT /admin/tournaments/:id/checkin`            | Administrator            | Set `slots` and optional `opensAt`, `game` and `format`                                                                                   |
| `POST /admin/tournaments/:id/checkin/close`     | Administrator            | Finalize the field                                                                                                                        |
| `POST /admin/tournaments/:id/checkin/end`       | Administrator            | Set `status` to `completed` or `cancelled`                                                                                                |
| `POST /tournaments/:id/registrations`           | Captain                  | Register `teamId` or join the waitlist                                                                                                    |
| `DELETE /tournaments/:id/registrations/:teamId` | Captain                  | Withdraw before the deadline                                                                                                              |
| `POST /tournaments/:id/check-in`                | Captain                  | Check in `teamId`                                                                                                                         |
| `GET /matches/:id/lobby?tournament=`            | Public                   | Lobby and viewer-specific details                                                                                                         |
| `PUT /admin/matches/:id/lobby`                  | Administrator            | Set `tournamentId`, `teamAId`, `teamBId`, `bestOf` and `faceitMatchId`. Send null for `nextMatchId` and `nextSlot` to use the server draw |
| `POST /matches/:id/lobby/report`                | Captain                  | Submit `scoreA`, `scoreB` and an optional `proofUrl`                                                                                      |
| `POST /matches/:id/lobby/sync`                  | Captain or administrator | Read a FACEIT comparison                                                                                                                  |
| `POST /matches/:id/lobby/dispute`               | Captain                  | Submit `reason` and optional `proofUrl`                                                                                                   |
| `GET /admin/disputes?status=open`               | Administrator            | Page through open or resolved cases, newest first. Pass `nextCursor` as `cursor`                                                          |
| `POST /admin/disputes/:id/resolve`              | Administrator            | Submit `scoreA`, `scoreB` and `note`                                                                                                      |

## Storage and local checks

After migration 0040, apply `0041_tournament_checkin_lobby.sql` and `0042_lobby_results.sql` in order. Account erasure clears tournament actor references even when the anonymized account row remains. See [release guidance](DEPLOYMENT.md#releasing-tournament-check-in-and-match-results).

```sh
pnpm db:migrate
pnpm test tests/checkin-lobby.test.ts tests/checkin-registration.test.ts tests/checkin-visibility.test.ts tests/match-progression.test.ts tests/lineups.test.ts
pnpm test:e2e checkin-lobby.spec.ts
```

Local tests use isolated storage, synthetic accounts and provider fixtures. Hosted quotas and live FACEIT responses require separate verification.
