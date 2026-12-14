import { useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Timer,
} from "lucide-react";
import {
  roundSize,
  type CheckInWindow,
  type CheckInResponse,
  type CheckInTeam,
  type Registration,
} from "../../../shared/checkin";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Dialog } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { gameLabels } from "../showcase";
import { TeamIcon } from "../teams/team-icon";
import { useClock, useMutation } from "./api";

export function TeamMark({ team }: { team: CheckInTeam }) {
  return team.iconPixels ? (
    <TeamIcon pixels={team.iconPixels} tag={team.tag} />
  ) : (
    <TeamCrest name={team.name} tag={team.tag} size={36} />
  );
}

function remaining(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function localInput(date: Date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 16);
}

function Countdown({ state }: { state: CheckInResponse }) {
  const { t, date } = useLocale();
  const clock = useClock(state.serverTime);
  const period = state.window!;
  const opens = Date.parse(period.opensAt);
  const closes = Date.parse(period.closesAt);
  const closed = period.phase === "closed" || clock >= closes;
  const open = !closed && clock >= opens;
  const progress = closed
    ? 100
    : open
      ? Math.min(100, ((clock - opens) / (closes - opens)) * 100)
      : 0;
  const label = closed
    ? t("checkin.closedAt", {
        date: date(period.closesAt, {
          dateStyle: "medium",
          timeStyle: "short",
        }),
      })
    : t(open ? "checkin.closesIn" : "checkin.opensIn", {
        time: remaining((open ? closes : opens) - clock),
      });
  return (
    <div
      className={`checkin-countdown is-${closed ? "closed" : open ? "open" : "scheduled"}`}
      style={{ "--progress": `${progress}%` } as CSSProperties}
    >
      <Timer size={18} aria-hidden="true" />
      <span role="timer" aria-live="off">
        {label}
      </span>
      <div className="checkin-progress" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}

function RegistrationRow({
  entry,
  canCheckIn,
  canWithdraw,
  onCheckIn,
  onWithdraw,
  busy,
}: {
  entry: Registration;
  canCheckIn: boolean;
  canWithdraw: boolean;
  onCheckIn: () => void;
  onWithdraw: () => void;
  busy: boolean;
}) {
  const { t } = useLocale();
  return (
    <li
      className={`checkin-row is-${entry.status}${entry.own ? " is-own" : ""}`}
    >
      {entry.waitlistPosition !== null && (
        <span className="checkin-position">
          {t("checkin.position", { position: entry.waitlistPosition })}
        </span>
      )}
      <TeamMark team={entry.team} />
      <div className="checkin-team">
        <strong>{entry.team.name}</strong>
        <small>
          [{entry.team.tag}]{entry.own && ` · ${t("checkin.yourTeam")}`}
          {entry.status === "waitlist" &&
            entry.checkedInAt &&
            ` · ${t("checkin.ready")}`}
        </small>
      </div>
      <span className={`checkin-status is-${entry.status}`}>
        {entry.status === "checked_in" && (
          <CheckCircle2 size={14} aria-hidden="true" />
        )}
        {t(`checkin.status.${entry.status}`)}
      </span>
      {entry.own && (canCheckIn || canWithdraw) && (
        <div className="checkin-actions">
          {canCheckIn && !entry.checkedInAt && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={onCheckIn}
            >
              {t("checkin.checkIn")}
            </button>
          )}
          {canWithdraw && entry.status !== "disqualified_noshow" && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={onWithdraw}
            >
              {t("checkin.withdraw")}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function MatchSetup({
  tournamentId,
  period,
}: {
  tournamentId: string;
  period: CheckInWindow;
}) {
  const { t } = useLocale();
  const [round, setRound] = useState(1);
  const [match, setMatch] = useState(1);
  const robin = period.format === "round_robin";
  const rounds = robin
    ? period.slots + (period.slots % 2) - 1
    : Math.ceil(Math.log2(period.slots));
  const matches = robin
    ? Math.floor(period.slots / 2)
    : roundSize(period.slots, round);
  return (
    <div className="checkin-register">
      <label>
        {t("checkin.round")}
        <select
          value={round}
          onChange={(event) => {
            setRound(Number(event.target.value));
            setMatch(1);
          }}
        >
          {Array.from({ length: rounds }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      <label>
        {t("checkin.match")}
        <select
          value={match}
          onChange={(event) => setMatch(Number(event.target.value))}
        >
          {Array.from({ length: matches }, (_, i) => (
            <option key={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      <Link
        to={`/matches/${tournamentId}~r${round}~m${match}`}
        className="button"
      >
        {t("checkin.openLobby")}
      </Link>
    </div>
  );
}

function AdminControls({
  tournamentId,
  state,
  apply,
}: {
  tournamentId: string;
  state: CheckInResponse;
  apply: (value: CheckInResponse) => void;
}) {
  const { t } = useLocale();
  const mutation = useMutation<CheckInResponse>(apply);
  const period = state.window;
  const editable = period?.phase !== "closed" && !state.registrations.length;
  const [game, setGame] = useState<string>(period?.game ?? "cs2");
  const [format, setFormat] = useState<string>(
    period?.format ?? "single_elimination",
  );
  const [slots, setSlots] = useState(String(period?.slots ?? 8));
  const [end, setEnd] = useState<"completed" | "cancelled" | null>(null);
  const [opensAt, setOpensAt] = useState(() =>
    localInput(new Date(period?.opensAt ?? Date.now() + 15 * 60000)),
  );
  const base = `/admin/tournaments/${encodeURIComponent(tournamentId)}/checkin`;
  function schedule(event: FormEvent) {
    event.preventDefault();
    if (editable)
      mutation.send(
        base,
        "PUT",
        {
          game,
          format,
          slots: Number(slots),
          opensAt: new Date(opensAt).toISOString(),
        },
        "checkin.saved",
      );
  }
  return (
    <details className="checkin-admin" open={!period}>
      <summary>
        <CalendarClock size={16} aria-hidden="true" />
        {t("checkin.admin.title")}
      </summary>
      <form className="checkin-admin-form" onSubmit={schedule}>
        {editable && (
          <>
            <label>
              {t("cmp.game")}
              <select
                value={game}
                onChange={(event) => setGame(event.target.value)}
              >
                <option value="cs2">{gameLabels.cs2}</option>
                <option value="valorant">{gameLabels.valorant}</option>
              </select>
            </label>
            <label>
              {t("cmp.format")}
              <select
                value={format}
                onChange={(event) => setFormat(event.target.value)}
              >
                <option value="single_elimination">
                  {t("checkin.format.single_elimination")}
                </option>
                <option value="round_robin">
                  {t("checkin.format.round_robin")}
                </option>
              </select>
            </label>
            <label>
              {t("checkin.admin.slots")}
              <input
                type="number"
                min={2}
                max={64}
                required
                value={slots}
                onChange={(event) => setSlots(event.target.value)}
              />
            </label>
            <label>
              {t("checkin.admin.opensAt")} (
              {Intl.DateTimeFormat().resolvedOptions().timeZone})
              <input
                type="datetime-local"
                required
                value={opensAt}
                onChange={(event) => setOpensAt(event.target.value)}
              />
            </label>
          </>
        )}
        <div className="button-row">
          {editable && (
            <>
              <button
                type="button"
                className="button"
                disabled={mutation.busy}
                onClick={() =>
                  mutation.send(
                    base,
                    "PUT",
                    { game, format, slots: Number(slots) },
                    "checkin.saved",
                  )
                }
              >
                {t("checkin.admin.startNow")}
              </button>
              <button
                className="button button-secondary"
                disabled={mutation.busy}
              >
                {t("checkin.admin.schedule")}
              </button>
            </>
          )}
          {state.window && state.window.phase !== "closed" && (
            <button
              type="button"
              className="text-button"
              disabled={mutation.busy}
              onClick={() =>
                mutation.send(
                  `${base}/close`,
                  "POST",
                  undefined,
                  "checkin.closedNotice",
                )
              }
            >
              {t("checkin.admin.close")}
            </button>
          )}
          {period?.finalizedAt && (
            <>
              <button
                type="button"
                className="button button-secondary"
                disabled={mutation.busy}
                onClick={() => setEnd("completed")}
              >
                {t("checkin.end.completed")}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={mutation.busy}
                onClick={() => setEnd("cancelled")}
              >
                {t("checkin.end.cancelled")}
              </button>
            </>
          )}
        </div>
        <Alert code={mutation.error} />
        <Alert code={mutation.success} success />
      </form>
      {end && (
        <Dialog title={t(`checkin.end.${end}`)} close={() => setEnd(null)}>
          <p>{t("checkin.end.help")}</p>
          <button
            type="button"
            className="button"
            onClick={() => {
              mutation.send(`${base}/end`, "POST", { status: end });
              setEnd(null);
            }}
          >
            {t(`checkin.end.${end}`)}
          </button>
        </Dialog>
      )}
    </details>
  );
}

export function CheckInPanel({
  tournamentId,
  state,
  apply,
}: {
  tournamentId: string;
  state: CheckInResponse;
  apply: (value: CheckInResponse) => void;
}) {
  const { t, number } = useLocale();
  const { account } = useSession();
  const mutation = useMutation<CheckInResponse>(apply);
  const [teamId, setTeamId] = useState("");
  const period = state.window;
  const main = state.registrations.filter(
    (entry) => entry.status !== "waitlist",
  );
  const waitlist = state.registrations.filter(
    (entry) => entry.status === "waitlist",
  );
  const count = (status: Registration["status"]) =>
    state.registrations.filter((entry) => entry.status === status).length;
  const base = `/tournaments/${encodeURIComponent(tournamentId)}`;
  const selected = state.captainTeams.some((team) => team.id === teamId)
    ? teamId
    : (state.captainTeams[0]?.id ?? "");
  const stats: [MessageKey, number, string][] = period
    ? [
        ["checkin.stat.checkedIn", count("checked_in"), "green"],
        ["checkin.stat.registered", count("registered"), "amber"],
        ["checkin.stat.waitlist", waitlist.length, "violet"],
        ["checkin.stat.slots", period.slots, "cyan"],
      ]
    : [];
  function row(entry: Registration) {
    return (
      <RegistrationRow
        key={entry.team.id}
        entry={entry}
        busy={mutation.busy}
        canCheckIn={period?.phase === "open"}
        canWithdraw={Boolean(period && period.phase !== "closed")}
        onCheckIn={() =>
          mutation.send(
            `${base}/check-in`,
            "POST",
            { teamId: entry.team.id },
            "checkin.checkedIn",
          )
        }
        onWithdraw={() =>
          mutation.send(
            `${base}/registrations/${entry.team.id}`,
            "DELETE",
            undefined,
            "checkin.withdrawn",
          )
        }
      />
    );
  }
  return (
    <section className="panel checkin-panel" aria-labelledby="checkin-title">
      <header className="checkin-head">
        <ClipboardList size={22} aria-hidden="true" />
        <div>
          <h2 id="checkin-title">{t("checkin.title")}</h2>
          {period && (
            <strong>
              {gameLabels[period.game]} · {t(`checkin.format.${period.format}`)}
            </strong>
          )}
          <p className="muted">
            {period && period.eventStatus !== "active"
              ? t(`checkin.${period.eventStatus}`)
              : t("checkin.subtitle")}
          </p>
        </div>
        {period && (
          <span className={`checkin-phase is-${period.phase}`}>
            {t(`checkin.phase.${period.phase}`)}
          </span>
        )}
      </header>
      {period ? (
        <>
          <Countdown key={state.serverTime} state={state} />
          <dl className="checkin-stats">
            {stats.map(([label, value, tone]) => (
              <div key={label} className={`is-${tone}`}>
                <dt>{t(label)}</dt>
                <dd>{number(value)}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="checkin-empty">{t("checkin.notOpen")}</p>
      )}
      {account && state.captainTeams.length > 0 && (
        <form
          className="checkin-register"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.send(
              `${base}/registrations`,
              "POST",
              { teamId: selected },
              "checkin.registered",
            );
          }}
        >
          <label>
            {t("checkin.team")}
            <select
              value={selected}
              onChange={(event) => setTeamId(event.target.value)}
            >
              {state.captainTeams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} [{team.tag}]
                </option>
              ))}
            </select>
          </label>
          <button className="button" disabled={mutation.busy || !selected}>
            {t("checkin.register")}
          </button>
        </form>
      )}
      <Alert code={mutation.error} />
      <Alert code={mutation.success} success />
      {period && (
        <div className="checkin-lists">
          <div>
            <h3>{t("checkin.mainList")}</h3>
            {main.length ? (
              <ol className="checkin-list">{main.map(row)}</ol>
            ) : (
              <p className="muted">{t("checkin.empty")}</p>
            )}
          </div>
          <div>
            <h3>{t("checkin.waitlist")}</h3>
            {waitlist.length ? (
              <ol className="checkin-list">{waitlist.map(row)}</ol>
            ) : (
              <p className="muted">{t("checkin.waitlistEmpty")}</p>
            )}
          </div>
        </div>
      )}
      {state.matchIds.length > 0 && (
        <div>
          <h3>{t("cmp.tab.matches")}</h3>
          <div className="button-row">
            {state.matchIds.map((id) => (
              <Link
                className="button button-secondary"
                key={id}
                to={`/matches/${id}`}
              >
                {id}
              </Link>
            ))}
          </div>
        </div>
      )}
      {account?.isAdmin &&
        period?.eventStatus === "active" &&
        period.finalizedAt &&
        count("checked_in") >= 2 && (
          <MatchSetup tournamentId={tournamentId} period={period} />
        )}
      {account?.isAdmin && (!period || period.eventStatus === "active") && (
        <AdminControls
          tournamentId={tournamentId}
          state={state}
          apply={apply}
        />
      )}
    </section>
  );
}
