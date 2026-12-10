import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSession } from "../../app/contexts";
import { Alert, Avatar, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import type {
  BannedUser,
  ModerationLogEntry,
} from "../../../shared/moderation";
import { fetchBans, fetchLog } from "./api";

export function LogTab() {
  const { t, date } = useLocale();
  const { request } = useSession();
  const [entries, setEntries] = useState<ModerationLogEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchLog(request, cursor)
      .then((result) => {
        if (!active) return;
        setEntries((current) =>
          cursor ? [...current, ...result.entries] : result.entries,
        );
        setMore(result.nextCursor);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("generic");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request, cursor]);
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
                {entry.teamId ? (
                  <Link to={`/teams/${entry.teamId}`}>{entry.teamName}</Link>
                ) : (
                  entry.teamName
                )}
              </strong>
              <p>{entry.reason}</p>
              <small>
                {t("mod.log.by", { name: entry.actorUsername })} ·{" "}
                {date(entry.createdAt, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </small>
            </div>
          </li>
        ))}
      </ul>
      {more && (
        <button
          className="button button-secondary load-more"
          onClick={() => setCursor(more)}
        >
          {t("common.more")}
        </button>
      )}
    </>
  );
}

export function BansTab() {
  const { t, date } = useLocale();
  const { request } = useSession();
  const [users, setUsers] = useState<BannedUser[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchBans(request, cursor)
      .then((result) => {
        if (!active) return;
        setUsers((current) =>
          cursor ? [...current, ...result.users] : result.users,
        );
        setMore(result.nextCursor);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("generic");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request, cursor]);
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
              <strong>
                <Link to={`/players/${user.id}`}>{user.username}</Link>
              </strong>
              <p>{user.banReason ?? t("mod.bans.noReason")}</p>
              <small>
                {t("mod.bans.since", {
                  date: date(user.bannedAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </small>
            </div>
          </li>
        ))}
      </ul>
      {more && (
        <button
          className="button button-secondary load-more"
          onClick={() => setCursor(more)}
        >
          {t("common.more")}
        </button>
      )}
      <p>
        <Link to="/admin">{t("mod.bans.manage")}</Link>
      </p>
    </>
  );
}
