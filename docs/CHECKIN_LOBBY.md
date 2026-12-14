# Tournament check-in and match lobbies

CGP adds team registration with a 30-minute check-in window to tournament pages, a match lobby where both captains confirm the result, and an administrator queue for match disputes.

## Check-in

An administrator opens **Check-in settings** on `/tournaments/:id`, sets the number of slots (2–64), and either starts check-in now or schedules the opening time. Check-in always closes 30 minutes after it opens. An administrator can also close it early.

Team captains register their teams from the same panel. Teams fill the main list until every slot is taken. Later teams join the waitlist in order. While check-in is open, a captain presses **Check in** for each registered team, including waitlisted ones.

When check-in closes, CGP finalizes the list once:

- Registered teams that did not check in become **Disqualified (no-show)**.
- Each freed slot goes to the next waitlisted team that has checked in.
- Waitlisted teams that did not check in stay on the waitlist.

Teams must be approved and not suspended to register, check in, move up from the waitlist or join a lobby. Finalization runs when anyone reads the check-in state after the closing time or when an administrator closes check-in. If a captain withdraws a team before the window closes, the next waitlisted team takes its slot. The panel shows a countdown based on server time, the main list, the waitlist and counts for each status.

## Match lobbies

An administrator opens a lobby on `/matches/:id`. The administrator chooses two checked-in teams, the series length (best of 1, 3 or 5), an optional FACEIT match ID and the bracket match that receives the winner. For showcase brackets, CGP suggests the next match and slot automatically. A lobby can be changed only while it is open. Changing it clears the submitted reports.

Each captain submits the series score with an optional HTTPS screenshot link:

- If both captains report the same score, the lobby is **Verified**. The winner is placed in the next lobby slot, and a new lobby is opened when needed.
- If the scores differ, the lobby becomes **Disputed** and an administrator dispute is opened automatically.
- Either captain can also open a dispute directly with a reason and an optional screenshot link. Only one dispute can be open for each match.

A captain or administrator can sync the FACEIT result for a lobby with a FACEIT match ID. With `FACEIT_API_KEY` or `FACEIT_DATA_API_KEY` configured, CGP reads `GET /data/v4/matches/{id}` and caches it for two minutes in `integration_cache`. FACEIT faction 1 is team A, and faction 2 is team B. Without a key, CGP returns a deterministic sandbox result labelled as sandbox data. The synced score is shown next to the captain reports for comparison. It does not verify the lobby by itself.

Lobby teams are real CGP teams. Lobby match IDs follow the showcase bracket format, for example `night-cup~r1~m1`.

## Disputes

Administrators review disputes in **Admin → Match disputes**. The tab lists open or resolved disputes with the reason, the opening team, screenshot links, both captain reports and the FACEIT score when available. Resolving a dispute requires the final score and a note. Resolution verifies the lobby and advances the winner in the same way as matching reports.

## API

All routes use `/api`. Writes require a session and `X-CSRF-Token`, and they pass the trusted-origin check. Every route has a per-account or per-client request limit.

| Route                                           | Access                   | Behavior                                                                                         |
| ----------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| `GET /tournaments/:id/checkin`                  | Public                   | Check-in window, registrations, the viewer's captain teams and server time                       |
| `PUT /admin/tournaments/:id/checkin`            | Administrator            | Body: `slots` and an optional `opensAt`. Opens or schedules check-in                             |
| `POST /admin/tournaments/:id/checkin/close`     | Administrator            | Closes and finalizes check-in                                                                    |
| `POST /tournaments/:id/registrations`           | Captain                  | Body: `teamId`. Registers the team or adds it to the waitlist                                    |
| `DELETE /tournaments/:id/registrations/:teamId` | Captain                  | Withdraws the team and promotes the waitlist                                                     |
| `POST /tournaments/:id/check-in`                | Captain                  | Body: `teamId`. Checks the team in while the window is open                                      |
| `GET /matches/:id/lobby?tournament=`            | Public                   | Lobby, reports, open dispute and the viewer's side                                               |
| `PUT /admin/matches/:id/lobby`                  | Administrator            | Body: `tournamentId`, `teamAId`, `teamBId`, `bestOf`, `faceitMatchId`, `nextMatchId`, `nextSlot` |
| `POST /matches/:id/lobby/report`                | Captain                  | Body: `scoreA`, `scoreB` and an optional `proofUrl`                                              |
| `POST /matches/:id/lobby/sync`                  | Captain or administrator | Refreshes the FACEIT result                                                                      |
| `POST /matches/:id/lobby/dispute`               | Captain                  | Body: `reason` and an optional `proofUrl`                                                        |
| `GET /admin/disputes?status=open`               | Administrator            | Open or resolved disputes, newest first                                                          |
| `POST /admin/disputes/:id/resolve`              | Administrator            | Body: `scoreA`, `scoreB` and `note`                                                              |

## Storage

Migration `0035_tournament_checkin_lobby.sql` adds `tournament_checkins`, `tournament_registrations`, `match_lobbies`, `match_reports` and `match_disputes`. Registrations are removed with their team. References to accounts are cleared when an account is erased, so tournament history stays consistent.

## Local checks

```sh
pnpm db:migrate
pnpm test tests/checkin-lobby.test.ts
pnpm dev
```

Sign in as an administrator, open check-in on `/tournaments/night-cup`, register and check in teams from captain accounts, close check-in, then open a lobby on `/matches/night-cup~r1~m1`. Submit reports from both captains and review disputes in the administrator panel.
