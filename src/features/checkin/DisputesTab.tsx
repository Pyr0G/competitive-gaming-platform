import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Gavel } from "lucide-react";
import {
  winsNeeded,
  type AdminDispute,
  type MatchLobby,
} from "../../../shared/checkin";
import { EmptyState } from "../../components/EmptyState";
import { Alert, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { TeamMark } from "./CheckInPanel";
import { LobbyReports, ProofLink, disputeReason } from "./MatchLobby";
import { useAdminDisputes, useMutation } from "./api";

function ResolveForm({
  dispute,
  done,
}: {
  dispute: AdminDispute;
  done: () => void;
}) {
  const { t } = useLocale();
  const mutation = useMutation<{ lobby: MatchLobby | null }>(done);
  const faceit = dispute.lobby.faceit;
  const [scoreA, setScoreA] = useState(String(faceit?.scoreA ?? ""));
  const [scoreB, setScoreB] = useState(String(faceit?.scoreB ?? ""));
  const [note, setNote] = useState("");
  const max = winsNeeded(dispute.lobby.bestOf);
  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.send(
      `/admin/disputes/${dispute.id}/resolve`,
      "POST",
      { scoreA: Number(scoreA), scoreB: Number(scoreB), note },
      "disputes.resolvedNotice",
    );
  }
  return (
    <form className="dispute-resolve" onSubmit={submit}>
      <div className="lobby-score-inputs">
        <label>
          {dispute.lobby.teamA?.tag ?? "A"}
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
          {dispute.lobby.teamB?.tag ?? "B"}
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
        {t("disputes.note")}
        <textarea
          rows={2}
          minLength={3}
          maxLength={1000}
          required
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <Alert code={mutation.error} />
      <button className="button" disabled={mutation.busy}>
        <Gavel size={16} aria-hidden="true" />
        {t("disputes.resolve")}
      </button>
    </form>
  );
}

function DisputeCard({
  dispute,
  done,
}: {
  dispute: AdminDispute;
  done: () => void;
}) {
  const { t, date } = useLocale();
  const { lobby } = dispute;
  const raisedBy =
    dispute.side === "a"
      ? lobby.teamA
      : dispute.side === "b"
        ? lobby.teamB
        : null;
  return (
    <article className={`dispute-card is-${dispute.status}`}>
      <header>
        <Link to={`/matches/${encodeURIComponent(lobby.matchId)}`}>
          {t("disputes.match", { id: lobby.matchId })}
        </Link>
        <time dateTime={dispute.createdAt}>
          {date(dispute.createdAt, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </header>
      <div className="dispute-teams">
        {[lobby.teamA, lobby.teamB].map((team, index) =>
          team ? (
            <span key={team.id}>
              <TeamMark team={team} />
              {team.name}
            </span>
          ) : (
            <span key={index}>{t("lobby.tbd")}</span>
          ),
        )}
      </div>
      <p className="dispute-reason">
        <small>
          {raisedBy
            ? t("disputes.raisedBy", { team: raisedBy.name })
            : t("disputes.system")}
        </small>
        {disputeReason(dispute, t)}
      </p>
      <ProofLink url={dispute.proofUrl} />
      <LobbyReports lobby={lobby} />
      {lobby.faceit?.scoreA != null && lobby.faceit.scoreB != null && (
        <p className="muted">
          {t("lobby.faceitResult", {
            a: lobby.faceit.scoreA,
            b: lobby.faceit.scoreB,
          })}
          {lobby.faceit.source &&
            ` · ${t(`lobby.source.${lobby.faceit.source}`)}`}
        </p>
      )}
      {dispute.status === "open" ? (
        <ResolveForm dispute={dispute} done={done} />
      ) : (
        <p className="dispute-outcome">
          {t("lobby.disputeResolved", {
            a: dispute.resolutionScoreA ?? "–",
            b: dispute.resolutionScoreB ?? "–",
          })}
          {dispute.resolutionNote && <small>{dispute.resolutionNote}</small>}
        </p>
      )}
    </article>
  );
}

export function DisputesTab() {
  const { t } = useLocale();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const resource = useAdminDisputes(status);
  const [notice, setNotice] = useState("");
  const done = () => {
    setNotice("disputes.resolvedNotice");
    resource.reload();
  };
  return (
    <div className="disputes-tab">
      <div className="disputes-filter" role="group">
        {(["open", "resolved"] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={status === value ? "active" : ""}
            aria-pressed={status === value}
            onClick={() => {
              setNotice("");
              setStatus(value);
            }}
          >
            {t(`disputes.filter.${value}`)}
          </button>
        ))}
      </div>
      <Alert code={notice} success />
      {resource.failed ? (
        <p className="alert alert-error">{t("disputes.loadFailed")}</p>
      ) : !resource.data ? (
        <Loading />
      ) : resource.data.disputes.length ? (
        <div className="disputes-list">
          {resource.data.disputes.map((dispute) => (
            <DisputeCard key={dispute.id} dispute={dispute} done={done} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon="alert"
          tone="amber"
          title={t("disputes.slotTitle")}
          help={t("disputes.slotHelp")}
        />
      )}
    </div>
  );
}
