import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Ban,
  Eye,
  History,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Loading } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import {
  teamStatuses,
  type ModeratedTeam,
  type TeamStatus,
} from "../../../shared/moderation";
import { fetchTeams } from "./api";
import {
  AlertDialog,
  DeleteDialog,
  EditDialog,
  HistoryDialog,
  StatusDialog,
  type DialogKind,
} from "./TeamDialogs";

type Filter = TeamStatus | "all";

export function TeamsTab({
  notify,
}: {
  notify: (message: MessageKey) => void;
}) {
  const { t } = useLocale();
  const { request } = useSession();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Filter>("all");
  const [teams, setTeams] = useState<ModeratedTeam[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<{
    kind: DialogKind;
    team: ModeratedTeam;
  } | null>(null);
  useEffect(() => {
    let active = true;
    fetchTeams(request, query, status, cursor)
      .then((result) => {
        if (!active) return;
        setTeams((current) =>
          cursor ? [...current, ...result.teams] : result.teams,
        );
        setMore(result.nextCursor);
        setError("");
        setLoading(false);
      })
      .catch((failure: { code?: string }) => {
        if (!active) return;
        setError(failure.code ?? "generic");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [request, query, status, cursor, revision]);
  function restart(next: () => void) {
    setLoading(true);
    setCursor(null);
    next();
  }
  function search(event: FormEvent) {
    event.preventDefault();
    restart(() => setQuery(draft.trim().toLowerCase()));
  }
  function finish(message: MessageKey) {
    setDialog(null);
    notify(message);
    restart(() => setRevision((value) => value + 1));
  }
  const open = (kind: DialogKind, team: ModeratedTeam) =>
    setDialog({ kind, team });
  return (
    <>
      <div className="filter-strip">
        <form className="input-with-icon team-search" onSubmit={search}>
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={draft}
            placeholder={t("mod.search")}
            aria-label={t("mod.search")}
            onChange={(event) => setDraft(event.target.value)}
          />
        </form>
        <div className="chip-group">
          {(["all", ...teamStatuses] as const).map((item) => (
            <button
              key={item}
              className={`chip${status === item ? " is-active" : ""}`}
              aria-pressed={status === item}
              onClick={() => restart(() => setStatus(item))}
            >
              {item === "all" ? t("mod.filter.all") : t(`mod.status.${item}`)}
            </button>
          ))}
        </div>
      </div>
      <Alert code={error} />
      {loading && teams.length === 0 ? (
        <Loading />
      ) : teams.length === 0 ? (
        <p className="muted">{t("mod.empty")}</p>
      ) : (
        <div className="table-scroll">
          <table className="mod-table">
            <thead>
              <tr>
                <th>{t("mod.col.team")}</th>
                <th>{t("mod.col.captain")}</th>
                <th>{t("mod.col.members")}</th>
                <th>{t("mod.col.status")}</th>
                <th>{t("mod.col.alerts")}</th>
                <th>{t("mod.col.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => (
                <tr key={team.id}>
                  <td>
                    <Link to={`/teams/${team.id}`} className="rank-team">
                      <TeamCrest name={team.name} tag={team.tag} size={30} />
                      <strong>{team.name}</strong>
                      <small>[{team.tag}]</small>
                    </Link>
                  </td>
                  <td>{team.captainUsername ?? t("mod.noCaptain")}</td>
                  <td>{team.memberCount}/5</td>
                  <td>
                    <span className={`mod-pill is-${team.status}`}>
                      {t(`mod.status.${team.status}`)}
                    </span>
                    {team.statusReason && (
                      <small className="mod-reason">{team.statusReason}</small>
                    )}
                  </td>
                  <td>{team.openAlerts}</td>
                  <td>
                    <div className="mod-actions">
                      <button
                        title={t("mod.action.edit")}
                        aria-label={t("mod.action.edit")}
                        onClick={() => open("edit", team)}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        title={t(
                          team.status === "review"
                            ? "mod.action.clearReview"
                            : "mod.action.review",
                        )}
                        aria-label={t(
                          team.status === "review"
                            ? "mod.action.clearReview"
                            : "mod.action.review",
                        )}
                        className={team.status === "review" ? "is-on" : ""}
                        onClick={() =>
                          open(
                            team.status === "review" ? "clearReview" : "review",
                            team,
                          )
                        }
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        title={t(
                          team.status === "suspended"
                            ? "mod.action.restore"
                            : "mod.action.suspend",
                        )}
                        aria-label={t(
                          team.status === "suspended"
                            ? "mod.action.restore"
                            : "mod.action.suspend",
                        )}
                        className={team.status === "suspended" ? "is-on" : ""}
                        onClick={() =>
                          open(
                            team.status === "suspended" ? "restore" : "suspend",
                            team,
                          )
                        }
                      >
                        {team.status === "suspended" ? (
                          <RotateCcw size={16} />
                        ) : (
                          <Ban size={16} />
                        )}
                      </button>
                      <button
                        title={t("mod.action.alert")}
                        aria-label={t("mod.action.alert")}
                        onClick={() => open("alert", team)}
                      >
                        <Send size={16} />
                      </button>
                      <button
                        title={t("mod.action.history")}
                        aria-label={t("mod.action.history")}
                        onClick={() => open("history", team)}
                      >
                        <History size={16} />
                      </button>
                      <button
                        title={t("mod.action.delete")}
                        aria-label={t("mod.action.delete")}
                        className="is-danger"
                        onClick={() => open("delete", team)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && (
        <button
          className="button button-secondary load-more"
          onClick={() => setCursor(more)}
        >
          {t("common.more")}
        </button>
      )}
      {dialog?.kind === "edit" && (
        <EditDialog
          team={dialog.team}
          close={() => setDialog(null)}
          done={finish}
        />
      )}
      {dialog &&
        (dialog.kind === "review" ||
          dialog.kind === "clearReview" ||
          dialog.kind === "suspend" ||
          dialog.kind === "restore") && (
          <StatusDialog
            kind={dialog.kind}
            team={dialog.team}
            close={() => setDialog(null)}
            done={finish}
          />
        )}
      {dialog?.kind === "alert" && (
        <AlertDialog
          team={dialog.team}
          close={() => setDialog(null)}
          done={finish}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          team={dialog.team}
          close={() => setDialog(null)}
          done={finish}
        />
      )}
      {dialog?.kind === "history" && (
        <HistoryDialog team={dialog.team} close={() => setDialog(null)} />
      )}
    </>
  );
}
