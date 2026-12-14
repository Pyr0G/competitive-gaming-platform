import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Crown, Trophy } from "lucide-react";
import type { LineupHistory, LineupHistoryPage } from "../../../shared/lineups";
import { useSession } from "../../app/contexts";
import { Alert, Loading, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";
import { gameLabels } from "../showcase/format";

function RecordRow({
  event,
  playerId,
}: {
  event: LineupHistory;
  playerId?: string;
}) {
  const { t, date, number } = useLocale();
  const { team, opponent, lineup, result } = event;
  const player = lineup.find((item) => item.id === playerId);
  return (
    <li className="lineup-record">
      <div className="lineup-heading">
        <strong>{event.name}</strong>
        <small>
          {gameLabels[event.game]}
          {event.bestOf && ` · BO${event.bestOf}`} ·{" "}
          {date(result?.confirmedAt ?? event.createdAt)}
        </small>
      </div>
      <div className="lineup-sides">
        <Link to={`/teams/${team.id}`}>{team.name}</Link>
        {result && (
          <b
            className={
              result.score > result.opponentScore ? "lineup-win" : "lineup-loss"
            }
          >
            {number(result.score)} – {number(result.opponentScore)}
          </b>
        )}
        {result &&
          (opponent ? (
            <Link to={`/teams/${opponent.id}`}>{opponent.name}</Link>
          ) : (
            <span className="muted">{t("lineups.hiddenTeam")}</span>
          ))}
      </div>
      <div className="lineup-heading">
        <small>
          {t(
            result
              ? "lineups.confirmed"
              : event.status === "active"
                ? "lineups.locked"
                : "lineups.completed",
          )}
          {player && <> · {t(`roster.${player.position}`)}</>}
        </small>
      </div>
      <details>
        <summary>{t("lineups.view")}</summary>
        <ul className="lineup-players">
          {lineup.map((member) => (
            <li key={member.id}>
              <Link to={`/players/${member.id}`}>
                {member.role === "captain" && (
                  <Crown size={14} aria-label={t("playerCard.captain")} />
                )}
                {member.username}
              </Link>
              <small>{t(`roster.${member.position}`)}</small>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

function History({ path, playerId }: { path: string; playerId?: string }) {
  const { t } = useLocale();
  const { request } = useSession();
  const [records, setRecords] = useState<LineupHistoryPage | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const more = useAction();
  useEffect(() => {
    const controller = new AbortController();
    request<LineupHistoryPage>(path, { signal: controller.signal })
      .then((page) => {
        if (!controller.signal.aborted) {
          setRecords(page);
          setError("");
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      });
    return () => controller.abort();
  }, [request, path, revision]);
  return (
    <section className="panel lineup-history">
      <h2>
        <Trophy size={20} aria-hidden="true" />
        {t("lineups.history")}
      </h2>
      {error ? (
        <>
          <Alert code={error} />
          <button
            className="text-button"
            onClick={() => setRevision(revision + 1)}
          >
            {t("common.retry")}
          </button>
        </>
      ) : !records ? (
        <Loading />
      ) : records.events.length ? (
        <ol className="lineup-list">
          {records.events.map((event) => (
            <RecordRow
              key={`${event.eventId}:${event.id}`}
              event={event}
              playerId={playerId}
            />
          ))}
        </ol>
      ) : (
        <p className="muted">
          {t(playerId ? "lineups.noPlayerEvents" : "lineups.noTeamEvents")}
        </p>
      )}
      <Alert code={more.error} />
      {records?.nextCursor && (
        <button
          className="button button-secondary"
          disabled={more.busy}
          onClick={() =>
            void more.run(async () => {
              const page = await request<LineupHistoryPage>(
                `${path}?cursor=${encodeURIComponent(records.nextCursor!)}`,
              );
              setRecords({
                ...page,
                events: [...records.events, ...page.events],
              });
            })
          }
        >
          {t("common.more")}
        </button>
      )}
    </section>
  );
}

export function TeamHistory({ teamId }: { teamId: string }) {
  return <History key={teamId} path={`/teams/${teamId}/history`} />;
}
export function PlayerHistory({ playerId }: { playerId: string }) {
  return (
    <History
      key={playerId}
      path={`/players/${playerId}/history`}
      playerId={playerId}
    />
  );
}
