import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Loading } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import {
  teamStatuses,
  type TeamActionTarget,
} from "../../../shared/moderation";
import { teamListPath } from "./api";
import { useModerationList } from "./useModerationList";
import { PageControls } from "./PageControls";
import { TeamDialog, type DialogKind } from "./TeamDialogs";
import { SanctionExpiry } from "./Sanction";
import { TeamActionButtons } from "../teams/TeamActionButtons";

export function TeamsTab({
  notify,
}: {
  notify: (message: MessageKey) => void;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const status =
    teamStatuses.find((item) => item === params.get("status")) ?? "all";
  const page = useModerationList(teamListPath(query, status), "teams");
  const { rows: teams, loading, error } = page;
  const [dialog, setDialog] = useState<{
    kind: DialogKind;
    team: TeamActionTarget;
  } | null>(null);
  function search(event: FormEvent) {
    event.preventDefault();
    setQuery(draft.trim().toLowerCase());
    page.reset();
  }
  function finish(message: MessageKey) {
    setDialog(null);
    notify(message);
    page.reset();
  }
  const open = (kind: DialogKind, team: TeamActionTarget) =>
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
              onClick={() => {
                setParams(item === "all" ? {} : { status: item }, {
                  replace: true,
                });
                page.reset();
              }}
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
        !error && <p className="muted">{t("mod.empty")}</p>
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
                    {team.status === "suspended" && (
                      <SanctionExpiry expiresAt={team.suspendedUntil} />
                    )}
                    {team.statusReason && (
                      <small className="mod-reason">{team.statusReason}</small>
                    )}
                  </td>
                  <td>{team.openAlerts}</td>
                  <td>
                    <div className="mod-actions">
                      <TeamActionButtons
                        team={team}
                        hasCaptain={team.captainId !== null}
                        open={open}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PageControls {...page} />
      {dialog && (
        <TeamDialog
          kind={dialog.kind}
          team={dialog.team}
          close={() => setDialog(null)}
          done={finish}
          refresh={page.reset}
        />
      )}
    </>
  );
}
