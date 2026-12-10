# Team moderation

This document describes the team moderation features of CGP. Everything here works in the local Worker runtime. It has not been verified on a hosted deployment.

## What is available

- Administrators open `/admin/moderation` from the administration page.
- Teams can be searched and filtered by status: active, under review or suspended.
- An administrator can edit a team name or tag, change its status, send an official alert to the captain and delete the team immediately. Official alerts require a current captain.
- Every action requires a reason and is written to the moderation log.
- Captains see the alert and its response deadline in a banner. The name, crest and roster templates ask them to review their team profile and acknowledge the notice.
- The ban overview lists banned accounts. Bans and unbans still happen in the users tab of `/admin`.

When a team loses its captain through account deletion, an administrator can offer captaincy to a remaining member from the team profile. The moderation log records the administrator, nominee, reason and outcome, including withdrawn or replaced offers.

The moderation center and API use the same team records as the signed-in team directory. The showcase and development preview switcher use demo data.

## Data

Migration `0013_team_moderation.sql` adds three tables:

| Table             | Purpose                                                                  |
| ----------------- | ------------------------------------------------------------------------ |
| `team_moderation` | One row per team that is under review or suspended. No row means active. |
| `team_alerts`     | Official alerts with a deadline and the captain's acknowledgement.       |
| `moderation_log`  | Append-only history. It keeps the team name after the team is deleted.   |

The migration also preserves existing approval and rejection history when a team is deleted. Migration `0014_pending_team_alert_order.sql` indexes pending alerts in delivery order. Migration `0016_team_status_revision.sql` indexes status changes in the existing moderation log. Apply the migrations locally with `pnpm db:migrate`.

## API

All administrator routes require a session of an administrator. Write routes also require the CSRF token and the same origin as every other write route.

| Method and path                         | Who           | Purpose                                |
| --------------------------------------- | ------------- | -------------------------------------- |
| `GET /api/admin/teams`                  | administrator | Search teams (`q`, `status`, `cursor`) |
| `POST /api/admin/teams/:id/status`      | administrator | Set `active`, `review` or `suspended`  |
| `PATCH /api/admin/teams/:id`            | administrator | Change name or tag                     |
| `POST /api/admin/teams/:id/delete`      | administrator | Delete the team immediately            |
| `POST /api/admin/teams/:id/alerts`      | administrator | Send an official alert                 |
| `GET /api/admin/teams/:id/alerts`       | administrator | Page through a team's alert history    |
| `GET /api/admin/moderation/log`         | administrator | Moderation log                         |
| `GET /api/admin/bans`                   | administrator | Banned accounts                        |
| `GET /api/me/team-alerts`               | signed in     | Pending alerts for the caller's teams  |
| `POST /api/team-alerts/:id/acknowledge` | captain       | Confirm an alert once                  |
| `GET /api/teams/:id/moderation`         | signed in     | Status of a team the caller can view   |

Signed-in players can find and open approved teams that are active or under review. Suspension hides a team from general search and from other players' directory and profile views. Captains retain access to their own teams, and administrators can open any team from the moderation center. Restoring a team keeps its original approval status.

Each team in `GET /api/admin/teams` includes its `status` and `statusRevision`. To change a status, send the values reviewed as `expectedStatus` and `expectedRevision`, along with the requested `status` and a `reason`. The revision starts at zero and advances with every recorded status decision, including restoration to active. If either value has changed, the Worker returns HTTP 409. Review the current team before retrying.

Alert history is ordered newest first. To retrieve older alerts, pass the response's `nextCursor` as the next request's `cursor`. A null cursor in the response marks the end of the history.

## Administrator access

Administrators are granted only through direct database interaction, as described in `docs/LOCAL_TESTING.md`. There is no route that changes roles.

## Checks

Run `pnpm check`. The Worker tests in `tests/moderation.test.ts` use the real local runtime and isolated SQLite storage.
