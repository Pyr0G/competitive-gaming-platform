import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  BadgeCheck,
  Flag,
  ImageIcon,
  RefreshCw,
  ShieldAlert,
  Swords,
} from "lucide-react";
import {
  winsNeeded,
  type CheckInTeam,
  type LobbyDispute,
  type LobbyResponse,
  type LobbySide,
  type MatchLobby as Lobby,
} from "../../../shared/checkin";
import { useSession } from "../../app/contexts";
import { Alert } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { TeamMark } from "./CheckInPanel";
import { useMutation } from "./api";

export function ProofLink({ url }: { url: string | null }) {
  const { t } = useLocale();
  if (!url) return null;
  return (
    <a
      className="lobby-proof"
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
    >
      <ImageIcon size={14} aria-hidden="true" />
      {t("lobby.proof")}
    </a>
  );
}

export function disputeReason(
  dispute: LobbyDispute,
  t: (key: MessageKey) => string,
) {
  return dispute.reason === "score_mismatch"
    ? t("lobby.reason.score_mismatch")
    : dispute.reason;
}

function TeamSlot({
  team,
  side,
}: {
  team: CheckInTeam | null;
  side: LobbySide;
}) {
  const { t } = useLocale();
  return (
    <div className={`lobby-team is-${side}`}>
      {team ? (
        <>
          <TeamMark team={team} />
          <strong>{team.name}</strong>
          <small>[{team.tag}]</small>
        </>
      ) : (
        <strong className="is-tbd">{t("lobby.tbd")}</strong>
      )}
    </div>
  );
}

export function LobbyReports({ lobby }: { lobby: Lobby }) {
  const { t } = useLocale();
  return (
    <div className="lobby-reports">
      {(["a", "b"] as const).map((side) => {
        const team = side === "a" ? lobby.teamA : lobby.teamB;
        const report = lobby.reports.find((item) => item.side === side);
        return (
          <div key={side} className={report ? "has-report" : ""}>
            <small>{team?.name ?? t("lobby.tbd")}</small>
            <strong>
              {report
                ? t("lobby.reported", { a: report.scoreA, b: report.scoreB })
                : t("lobby.waiting")}
            </strong>
            <ProofLink url={report?.proofUrl ?? null} />
          </div>
        );
      })}
    </div>
  );
}

function ReportForm({
  lobby,
  base,
  apply,
}: {
  lobby: Lobby;
  base: string;
  apply: (value: LobbyResponse) => void;
}) {
  const { t } = useLocale();
  const mutation = useMutation<LobbyResponse>(apply);
  const [scoreA, setScoreA] = useState("");
  const [scoreB, setScoreB] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const max = winsNeeded(lobby.bestOf);
  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.send(
      `${base}/report`,
      "POST",
      { scoreA: Number(scoreA), scoreB: Number(scoreB), proofUrl },
      "lobby.reportedNotice",
    );
  }
  return (
    <form className="lobby-report-form" onSubmit={submit}>
      <h3>{t("lobby.yourReport")}</h3>
      <div className="lobby-score-inputs">
        <label>
          {t("lobby.scoreFor", { team: lobby.teamA?.tag ?? "A" })}
          <input
            type="number"
            min={0}
            max={max}
            required
            value={scoreA}
            onChange={(event) => setScoreA(event.target.value)}
          />
        </label>
        <span aria-hidden="true">:</span>
        <label>
          {t("lobby.scoreFor", { team: lobby.teamB?.tag ?? "B" })}
          <input
            type="number"
            min={0}
            max={max}
            required
            value={scoreB}
            onChange={(event) => setScoreB(event.target.value)}
          />
        </label>
      </div>
      <label>
        {t("lobby.proofUrl")}
        <input
          type="url"
          inputMode="url"
          maxLength={2048}
          placeholder="https://"
          value={proofUrl}
          onChange={(event) => setProofUrl(event.target.value)}
        />
        <small>{t("lobby.proofHelp")}</small>
      </label>
      <Alert code={mutation.error} />
      <Alert code={mutation.success} success />
      <button className="button" disabled={mutation.busy}>
        <BadgeCheck size={16} aria-hidden="true" />
        {t("lobby.confirm")}
      </button>
    </form>
  );
}

function DisputeForm({
  base,
  apply,
}: {
  base: string;
  apply: (lobby: Lobby | null) => void;
}) {
  const { t } = useLocale();
  const mutation = useMutation<{ lobby: Lobby | null }>((value) =>
    apply(value.lobby),
  );
  const [reason, setReason] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  return (
    <details className="lobby-dispute-form">
      <summary>
        <Flag size={15} aria-hidden="true" />
        {t("lobby.disputeTitle")}
      </summary>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.send(
            `${base}/dispute`,
            "POST",
            { reason, proofUrl },
            "lobby.disputed",
          );
        }}
      >
        <label>
          {t("lobby.disputeReason")}
          <textarea
            rows={3}
            minLength={3}
            maxLength={1000}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <label>
          {t("lobby.proofUrl")}
          <input
            type="url"
            maxLength={2048}
            placeholder="https://"
            value={proofUrl}
            onChange={(event) => setProofUrl(event.target.value)}
          />
        </label>
        <Alert code={mutation.error} />
        <Alert code={mutation.success} success />
        <button className="button button-secondary" disabled={mutation.busy}>
          {t("lobby.disputeSubmit")}
        </button>
      </form>
    </details>
  );
}

function AdminSetup({
  matchId,
  tournamentId,
  state,
  apply,
}: {
  matchId: string;
  tournamentId: string;
  state: LobbyResponse;
  apply: (value: LobbyResponse) => void;
}) {
  const { t } = useLocale();
  const mutation = useMutation<LobbyResponse>(apply);
  const lobby = state.lobby;
  const teams = state.eligibleTeams;
  const [teamA, setTeamA] = useState(lobby?.teamA?.id ?? "");
  const [teamB, setTeamB] = useState(lobby?.teamB?.id ?? "");
  const [bestOf, setBestOf] = useState(String(lobby?.bestOf ?? 3));
  const [faceitId, setFaceitId] = useState(lobby?.faceit?.matchId ?? "");
  if (!teams.length && !lobby)
    return <p className="muted lobby-admin-note">{t("lobby.admin.noTeams")}</p>;
  function save(event: FormEvent) {
    event.preventDefault();
    mutation.send(
      `/admin/matches/${encodeURIComponent(matchId)}/lobby`,
      "PUT",
      {
        tournamentId,
        teamAId: teamA || null,
        teamBId: teamB || null,
        bestOf: Number(bestOf),
        faceitMatchId: faceitId.trim() || null,
        nextMatchId: null,
        nextSlot: null,
      },
      "lobby.saved",
    );
  }
  const options = [...teams];
  for (const team of [lobby?.teamA, lobby?.teamB])
    if (team && !options.some((item) => item.id === team.id))
      options.push(team);
  return (
    <details className="lobby-admin" open={!lobby}>
      <summary>{t("lobby.admin.title")}</summary>
      <form className="lobby-admin-form" onSubmit={save}>
        {(
          [
            ["lobby.admin.teamA", teamA, setTeamA],
            ["lobby.admin.teamB", teamB, setTeamB],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label}>
            {t(label)}
            <select value={value} onChange={(event) => set(event.target.value)}>
              <option value="">{t("lobby.tbd")}</option>
              {options.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} [{team.tag}]
                </option>
              ))}
            </select>
          </label>
        ))}
        <label>
          {t("lobby.admin.bestOf")}
          <select
            value={bestOf}
            onChange={(event) => setBestOf(event.target.value)}
          >
            {[1, 3, 5].map((count) => (
              <option key={count} value={count}>
                {t("lobby.admin.bo", { count })}
              </option>
            ))}
          </select>
        </label>
        {state.game === "cs2" && (
          <label>
            {t("lobby.admin.faceitId")}
            <input
              maxLength={64}
              pattern="[A-Za-z0-9\-]{6,64}"
              placeholder="1-00000000-0000-0000-0000-000000000000"
              value={faceitId}
              onChange={(event) => setFaceitId(event.target.value)}
            />
          </label>
        )}
        <p className="muted">
          {lobby?.nextMatchId
            ? t("lobby.admin.next", { match: lobby.nextMatchId })
            : t(
                state.format === "round_robin"
                  ? "lobby.admin.roundRobin"
                  : "lobby.admin.elimination",
              )}
        </p>
        <Alert code={mutation.error} />
        <Alert code={mutation.success} success />
        <button className="button" disabled={mutation.busy}>
          {t("lobby.admin.save")}
        </button>
      </form>
    </details>
  );
}

export function MatchLobbyPanel({
  matchId,
  tournamentId,
  state,
  replace,
}: {
  matchId: string;
  tournamentId: string;
  state: LobbyResponse;
  replace: (value: LobbyResponse) => void;
}) {
  const { t, date } = useLocale();
  const { account } = useSession();
  const sync = useMutation<LobbyResponse>(replace);
  const lobby = state.lobby;
  const isAdmin = Boolean(account?.isAdmin);
  const base = `/matches/${encodeURIComponent(matchId)}/lobby`;
  const apply = (value: Lobby | null) => replace({ ...state, lobby: value });
  const active = state.eventStatus === "active";
  const captain = state.viewerSide !== null;
  const ready = Boolean(lobby?.teamA && lobby?.teamB);
  const winner =
    lobby?.winner === "a"
      ? lobby.teamA
      : lobby?.winner === "b"
        ? lobby.teamB
        : null;
  return (
    <section className="panel lobby-panel" aria-labelledby="lobby-title">
      <header className="lobby-head">
        <Swords size={22} aria-hidden="true" />
        <div>
          <h2 id="lobby-title">{t("lobby.title")}</h2>
          <p className="muted">
            {active
              ? t("lobby.subtitle")
              : t(
                  state.eventStatus === "completed"
                    ? "checkin.completed"
                    : "checkin.cancelled",
                )}
          </p>
        </div>
        {lobby && (
          <span className={`lobby-status is-${lobby.status}`}>
            {lobby.status === "disputed" && (
              <ShieldAlert size={14} aria-hidden="true" />
            )}
            {lobby.status === "verified" && (
              <BadgeCheck size={14} aria-hidden="true" />
            )}
            {t(`lobby.status.${lobby.status}`)}
          </span>
        )}
      </header>
      {lobby ? (
        <>
          <div className="lobby-versus">
            <TeamSlot team={lobby.teamA} side="a" />
            <div className="lobby-score">
              <b className={lobby.winner === "a" ? "is-winner" : ""}>
                {lobby.scoreA ?? "–"}
              </b>
              <span>:</span>
              <b className={lobby.winner === "b" ? "is-winner" : ""}>
                {lobby.scoreB ?? "–"}
              </b>
              <small>{t("lobby.admin.bo", { count: lobby.bestOf })}</small>
            </div>
            <TeamSlot team={lobby.teamB} side="b" />
          </div>
          {lobby.faceit && (
            <div className="lobby-faceit">
              <div>
                <small>{t("lobby.faceit")}</small>
                <code>{lobby.faceit.matchId}</code>
              </div>
              <strong>
                {lobby.faceit.source === "live" &&
                lobby.faceit.scoreA !== null &&
                lobby.faceit.scoreB !== null
                  ? t("lobby.faceitResult", {
                      a: lobby.faceit.scoreA,
                      b: lobby.faceit.scoreB,
                    })
                  : t("lobby.faceitPending")}
              </strong>
              {lobby.faceit.state && (
                <span className="muted">
                  {t(`lobby.faceitState.${lobby.faceit.state}`)}
                </span>
              )}
              {lobby.faceit.source && (
                <span className={`lobby-source is-${lobby.faceit.source}`}>
                  {t(`lobby.source.${lobby.faceit.source}`)}
                </span>
              )}
              {active && (captain || isAdmin) && (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={sync.busy}
                  onClick={() =>
                    sync.send(`${base}/sync`, "POST", undefined, "lobby.synced")
                  }
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  {t("lobby.sync")}
                </button>
              )}
              <Alert code={sync.error} />
            </div>
          )}
          {ready && (captain || isAdmin) && <LobbyReports lobby={lobby} />}
          {lobby.status === "verified" && (
            <div className="lobby-verified">
              <BadgeCheck size={18} aria-hidden="true" />
              <span>
                {lobby.verifiedAt &&
                  t("lobby.verifiedAt", {
                    date: date(lobby.verifiedAt, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }),
                  })}
                {winner &&
                  lobby.nextMatchId &&
                  ` ${t("lobby.advances", { team: winner.name })}`}
              </span>
              {lobby.nextMatchId && (
                <Link
                  className="text-button"
                  to={`/matches/${encodeURIComponent(lobby.nextMatchId)}`}
                >
                  {t("lobby.openNext")}
                </Link>
              )}
            </div>
          )}
          {lobby.dispute && (
            <div className={`lobby-dispute is-${lobby.dispute.status}`}>
              <ShieldAlert size={18} aria-hidden="true" />
              <div>
                <strong>
                  {lobby.dispute.status === "open"
                    ? t("lobby.disputeOpen")
                    : t("lobby.disputeResolved", {
                        a: lobby.dispute.resolutionScoreA ?? "–",
                        b: lobby.dispute.resolutionScoreB ?? "–",
                      })}
                </strong>
                <p>{disputeReason(lobby.dispute, t)}</p>
                {lobby.dispute.resolutionNote && (
                  <p className="muted">{lobby.dispute.resolutionNote}</p>
                )}
                <ProofLink url={lobby.dispute.proofUrl} />
              </div>
            </div>
          )}
          {active && captain && ready && lobby.status === "open" && (
            <>
              <ReportForm
                key={lobby.reports.length}
                lobby={lobby}
                base={base}
                apply={replace}
              />
              <DisputeForm base={base} apply={apply} />
            </>
          )}
        </>
      ) : (
        <p className="muted">{t("lobby.notReady")}</p>
      )}
      {active && isAdmin && (!lobby || lobby.status === "open") && (
        <AdminSetup
          key={lobby?.matchId ?? "new"}
          matchId={matchId}
          tournamentId={tournamentId}
          state={state}
          apply={replace}
        />
      )}
    </section>
  );
}
