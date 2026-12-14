# Teams, invitations and rosters

## Playing for a team

Each player can belong to one team per game. Creating a team counts immediately, including while it awaits review. A team has up to five starters and two substitutes. The captain takes one of those places and can play in either position. A ban hides a player but keeps their place reserved.

1. In **Teams**, choose **Create team**, enter the name and tag, and pick CS2 or Valorant. The founder becomes the captain and first starter. Guests can prepare a draft before signing up.
2. A moderator reviews the submission. After approval, open the team page and select **Invite a player**. Copy the invitation link or code while it is displayed. Send it privately. Anyone who obtains it can use it.
3. The invited player opens the link or chooses **Join a team** in Teams, signs in, checks the destination, then confirms. Admission is immediate. The player fills an open starter place first, then a substitute place.
4. The captain can move players between positions, swap two players, remove a member, or open recruitment. Recruitment highlights teams with vacancies in the signed-in directory. Closing recruitment removes that listing from the recruiting filter. Invited players can still join.
5. Members can leave from the team page. If a team is hidden, they can leave from their own player card. A captain must first transfer the role to a consenting member or disband the team. See [captain succession](ACCOUNT_PRIVACY.md) for recovery after account deletion.

Each team has one active invitation. It works once and expires after seven days. Replacing or revoking it invalidates the previous link and code immediately. A captain change or ban, suspension, change of name or tag, resubmission or closure also invalidates it. The Worker stores a SHA-256 digest. The code travels in the URL fragment and authenticated request body. The browser may keep a pending code in tab storage to resume sign-in. A preview reserves no place. The join transaction rechecks the account, eligibility, code, lock and capacity before consuming the invitation.

## Identity, visibility and moderation

Live names and tags must each be unique, ignoring case after Unicode NFKC normalization. Names have 3–32 code points, begin with a letter or number, and allow letters, combining marks, numbers, spaces, periods, straight apostrophes and hyphens. Tags have 2–5 uppercase ASCII letters or digits. Team IDs stay fixed through edits. The API defaults new teams to CS2 when the game is omitted. A legacy team without a game must set one before recruitment or invitations. Existing memberships are preserved during upgrade. If a legacy roster exceeds capacity, reduce or rebalance it before inviting players.

Approved, unsuspended team pages, including teams under review, are public. Player profiles link all visible current memberships. The directory and general search require sign-in. The captain and administrators can open unpublished teams. Other members see a placeholder on their own card and in captaincy offers for a hidden team. Their account exports omit its name and tag. Banned and deleted players do not appear in public rosters or historical lineups.

**Team settings** lets the captain change the name, tag and icon. A published team keeps its recorded game. A rejected submission with only its captain can change games if eligible. Changes return the team to the moderation queue. Memberships remain intact and the edited content stays hidden until approved. Resubmission does not lift a suspension. If another tab or a moderator changed the settings, refresh the team and review the current artwork before editing again.

### Icon policy

The default is a generated crest. Use custom artwork only with permission to publish it. Do not include private details, impersonation, hateful content or explicit material. Moderators should reject submissions that violate these rules and use the existing suspension and alert tools for published violations.

The browser accepts PNG, JPEG or WebP files up to 2 MiB. An optional HTTPS image address must support cross-origin image access. Submitting a linked image contacts its host from the browser and can reveal the submitter's IP address. CGP receives a fixed 32 × 32 RGBA snapshot (4,096 bytes before Base64 encoding). Source addresses, original files and file metadata are excluded from the team record. Viewers use the reviewed pixels. Changing the remote image has no effect on a published icon.

## Closure and tournament history

Disbanding is permanent. It releases memberships, names and tags and ends outstanding offers. An approved team closed in good standing keeps a read-only page at its original ID, with its final name, tag, game, closure date and recorded tournament history. Personal identifiers in the archived final roster stay private. A team closed while unpublished, under moderation or removed by a moderator has no public archive. A new team reusing a name gets a new ID and a separate history.

[Tournament check-in](CHECKIN_LOBBY.md) uses the lineup model from migration 0036. Registration locks the roster, including on the waitlist. Withdrawal or exclusion at finalization releases the event lock. The Guide and sample matches do not populate history. A player appears in tournament history only through a recorded lineup, including their position on a former team. Being listed as a substitute does not establish that the player played a map.

- A `lineup_events` row supplies an event ID, name, game and team capacity. Inserting a `lineup_entries` row atomically checks eligibility and records the team identity, captain, positions and active CS2 identity references. The roster needs five starters, at most two substitutes, and eligible accounts. A player cannot represent two teams in the event. Event and result IDs use up to 128 ASCII letters, digits or `._~-` characters. Timestamps use UTC with millisecond precision.
- The `active_team_locks` view covers every active registration. Joining, leaving, removal, position changes, handover, profile edits and team closure pause until all relevant events finish or are cancelled. Confirming a match alone leaves the roster locked. Account erasure clears the lineup references without opening a new place. A separate reservation prevents reuse of a registered CS2 identity in the same event until completion or cancellation.
- Confirmed BO1, BO3 and BO5 scores use `lineup_results`. Each result refers to the two entries and has a private source. Player and team pages read these scores from their own side of the match. Cancelled events are excluded. No public response contains the private result source or FACEIT ownership reference.
- Captain edits leave registered names and tags intact. When a moderator corrects a name or tag, only historical fields displaying the affected value receive the correction. The original snapshots stay private and unchanged. Team, player and opponent histories use the same corrections after closure. Moderation can also hide an opponent.

## API

All paths below are under `/api`. Mutations require an active session, same-origin request and CSRF token. Send the reviewed invitation ID or membership timestamp when editing to avoid applying an old action to a replacement.

| Method and path | Behavior |
| --- | --- |
| `GET /teams` | Signed-in paginated directory. Accepts `q`, `game`, `recruiting=true` and `cursor`. |
| `GET /teams/:id`, `GET /players/:id/teams` | Public team and membership reads with visibility checks. Player memberships accept `cursor`. |
| `POST /teams`, `POST /teams/:id/resubmit`, `PATCH /teams/:id/settings` | Create or submit for review. For settings, send the captain's `captainOptions.settingsRevision` from the opened team as `expectedRevision`. A stale revision returns HTTP 409. |
| `POST /teams/:id/invitations`, `DELETE /teams/:id/invitations/:invitationId` | Issue with `expectedId` set to null, replace with the current ID or revoke by ID. |
| `POST /team-invitations/preview`, `POST /team-invitations/join` | Check or redeem a `code`. Expired, revoked, full, locked, already a member and same-game conflicts have distinct errors. |
| `PATCH /teams/:id/recruitment` | Set the boolean `recruiting` preference. |
| `POST /teams/:id/position` | Send `memberId`, `joinedAt`, `position` and optionally `swapWith` and `swapJoinedAt`. |
| `POST /teams/:id/remove`, `POST /teams/:id/leave` | Both require `joinedAt`. Removal also requires `memberId`. |
| `POST /teams/:id/close` | Captain confirms the current `name` and `tag`. |
| `GET /teams/:id/history`, `GET /players/:id/history` | Public history with optional `cursor`. Follow `nextCursor` for more. |
