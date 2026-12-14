import { Link } from "react-router-dom";
import { Alert, Avatar, Loading } from "../../components/ui";
import { retainedPlayerName, useLocale } from "../../i18n";
import { useModerationList } from "./useModerationList";
import { PageControls } from "./PageControls";
import { SanctionExpiry } from "./Sanction";

export function LogTab() {
  const { t, date } = useLocale();
  const page = useModerationList("/admin/moderation/log", "entries");
  const { rows: entries, loading, error } = page;
  if (loading && entries.length === 0) return <Loading />;
  return (
    <>
      <Alert code={error} />
      {entries.length === 0 && !error && (
        <p className="muted">{t("mod.log.empty")}</p>
      )}
      <ul className="mod-feed">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span className={`mod-pill is-log-${entry.action}`}>
              {t(`mod.logAction.${entry.action}`)}
            </span>
            <div>
              <strong>
                {entry.teamId && entry.teamExists ? (
                  <Link to={`/teams/${entry.teamId}`}>{entry.teamName}</Link>
                ) : (
                  entry.teamName
                )}
              </strong>
              {entry.handover && (
                <p>
                  {t("handover.nominee")} ·{" "}
                  {retainedPlayerName(entry.handover.nomineeUsername, t)} ·{" "}
                  {t(`handover.outcome.${entry.handover.outcome}`)}
                  {entry.handover.decidedByUsername !== null &&
                    ` · ${retainedPlayerName(entry.handover.decidedByUsername, t)}`}
                  {entry.handover.decidedAt &&
                    ` · ${date(entry.handover.decidedAt, { dateStyle: "medium", timeStyle: "short" })}`}
                </p>
              )}
              <p>{entry.reason}</p>
              {entry.action === "suspend" && (
                <SanctionExpiry expiresAt={entry.expiresAt} />
              )}
              <small>
                {t("mod.log.by", {
                  name: retainedPlayerName(entry.actorUsername, t),
                })}{" "}
                ·{" "}
                {date(entry.createdAt, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </small>
            </div>
          </li>
        ))}
      </ul>
      <PageControls {...page} />
    </>
  );
}

export function BansTab() {
  const { t, date } = useLocale();
  const page = useModerationList("/admin/bans", "users");
  const { rows: users, loading, error } = page;
  if (loading && users.length === 0) return <Loading />;
  return (
    <>
      <Alert code={error} />
      {users.length === 0 && !error && (
        <p className="muted">{t("mod.bans.empty")}</p>
      )}
      <ul className="mod-feed">
        {users.map((user) => (
          <li key={user.id}>
            <Avatar name={user.username} />
            <div>
              <strong>{user.username}</strong>
              <p>{user.banReason ?? t("mod.bans.noReason")}</p>
              <small>
                {t("mod.bans.since", {
                  date: date(user.bannedAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </small>
              <SanctionExpiry expiresAt={user.bannedUntil} />
            </div>
          </li>
        ))}
      </ul>
      <PageControls {...page} />
      <p>
        <Link to="/admin">{t("mod.bans.manage")}</Link>
      </p>
    </>
  );
}
