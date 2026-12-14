# Player and team moderation

This guide covers local CGP moderation. Timed restrictions and administrator controls on registered team profiles have yet to be verified on hosting.

## What is available

- Administrators open `/admin/moderation` from the administration page.
- Administrators can search teams and filter by status (active, under review or suspended).
- An administrator can edit a team name or tag, change its status, send an official alert to the captain and close a team when no active tournament locks its roster. Official alerts require a current captain.
- The moderation log records each team change with its reason or alert message.
- Captains see the alert and its response deadline in a banner. The name, crest and roster templates ask them to review their team profile and acknowledge the notice.
- The ban overview lists banned accounts. Bans and unbans still happen in the users tab of `/admin`.

When a team loses its captain through account deletion, an administrator can offer captaincy to a remaining member from the team profile. The moderation log records the administrator, nominee, reason and outcome, including withdrawn or replaced offers.

On a registered team profile, only administrators see **Admin quick actions**. The toolbar uses the same controls and stored records as the moderation center, even when demo mode is off. The **Local preview** toolbar on showcase teams changes browser data only. Preview roles grant no administrator privileges.

## Player bans and team suspensions

The default duration is **Indefinite**. Administrators can instead select **1 hour**, **1 day**, **7 days** or **30 days**. Captains and administrators can see the suspension deadline on the team profile.

CGP checks the deadline on each request. When a ban ends, the player can sign in again. Revoked sessions stay invalid. A team returns to active moderation status when its suspension ends. Its approval status stays unchanged.

If an appeal succeeds, an administrator can use **Unban user** or **Restore team** before the deadline and record the reason. The action log keeps the original deadline and records the early decision separately. Automatic expiry leaves the original entry in place.

## Data

Migration `0013_team_moderation.sql` adds three tables.

| Table             | Purpose                                                                |
| ----------------- | ---------------------------------------------------------------------- |
| `team_moderation` | Review or suspension details. Expired rows can remain in storage.      |
| `team_alerts`     | Official alerts with a deadline and the captain's acknowledgement.     |
| `moderation_log`  | Append-only history. It keeps the team name after the team is deleted. |

The migration also preserves existing approval and rejection history when a team is deleted. Migration `0014_pending_team_alert_order.sql` indexes pending alerts in delivery order. Migration `0016_team_status_revision.sql` indexes status changes in the existing moderation log. Apply the migrations locally with `pnpm db:migrate`.

Migration `0034_timed_sanctions.sql` adds deadlines and preserves existing bans and suspensions as indefinite. Use `banned_users` and `current_team_moderation` to check restrictions in force.

## API

All administrator routes require a session of an administrator. Write routes also require the CSRF token and the same origin as every other write route.

| Method and path                         | Who           | Purpose                                |
| --------------------------------------- | ------------- | -------------------------------------- |
| `GET /api/admin/teams`                  | administrator | Search teams (`q`, `status`, `cursor`) |
| `POST /api/admin/teams/:id/status`      | administrator | Set `active`, `review` or `suspended`  |
| `PATCH /api/admin/teams/:id`            | administrator | Change name or tag                     |
| `POST /api/admin/teams/:id/delete`      | administrator | Close a team and hide its archive     |
| `POST /api/admin/teams/:id/alerts`      | administrator | Send an official alert                 |
| `GET /api/admin/teams/:id/alerts`       | administrator | Page through a team's alert history    |
| `GET /api/admin/moderation/log`         | administrator | Moderation log                         |
| `GET /api/admin/bans`                   | administrator | Banned accounts                        |
| `POST /api/admin/users/:id/ban`         | administrator | Ban a player                           |
| `POST /api/admin/users/:id/unban`       | administrator | Lift a current ban                     |
| `GET /api/me/team-alerts`               | signed in     | Pending alerts for the caller's teams  |
| `POST /api/team-alerts/:id/acknowledge` | captain       | Confirm an alert once                  |
| `GET /api/teams/:id/moderation`         | signed in     | Status of a team the caller can view   |

Anyone can open an approved team that is active or under review. Search and directory access require sign-in. Suspension hides a team from general search and from other players' directory and profile views. Captains retain access to their own teams, and administrators can open any team from the moderation center. Restoring a team keeps its original approval status. Suspension invalidates current invitations. The captain can still correct a rejected submission during suspension. Check the [icon policy](TEAMS.md#icon-policy) when reviewing a submission. Tournament locks block deletion until all active entries end.

Each team in `GET /api/admin/teams` includes its `status`, `statusRevision` and `suspendedUntil`. To change a status, send the values reviewed as `expectedStatus` and `expectedRevision`, along with the requested `status` and a `reason`. The revision starts at zero and advances with every recorded status decision. Automatic expiry changes the effective status and keeps the last revision. If either value has changed, the Worker returns HTTP 409. Review the current team before retrying.

For a player ban or a team status change to `suspended`, send a `reason` and optionally a numeric `durationHours` of `1`, `24`, `168` or `720`. Omit the duration for an indefinite restriction. The server calculates the UTC deadline and records it as `expiresAt` in the relevant action log.

For both bans and unbans, copy `banRevision` from the reviewed account in `GET /api/admin/users` into `expectedRevision` and include the `reason`. The revision starts at zero and changes with every recorded ban or unban. For a first ban, omitting the revision is equivalent to zero. Unbanning always requires a revision. A stale decision or an attempt to lift an expired ban returns HTTP 409. Refresh the account before making another decision.

Alert history is ordered newest first. To retrieve older alerts, pass the response's `nextCursor` as the next request's `cursor`. A null cursor in the response marks the end of the history.

## Administrator access

Grant or revoke administrator access through [direct database changes](LOCAL_TESTING.md#administrator-access). There is no route that changes roles.

## Checks

Run `pnpm check` and `pnpm test:e2e` using the [local testing guide](LOCAL_TESTING.md#automated-checks).
