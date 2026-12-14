import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import type { TeamActionTarget } from "../../../shared/moderation";
import { showFlash } from "../../components/Flash";
import { useLocale, type MessageKey } from "../../i18n";
import { TeamDialog, type DialogKind } from "../moderation/TeamDialogs";
import { TeamActionButtons } from "./TeamActionButtons";

export function StoredTeamAdminRail({
  team,
  hasCaptain,
  refresh,
  loading,
}: {
  team: TeamActionTarget;
  hasCaptain: boolean;
  refresh: () => void;
  loading: boolean;
}) {
  const { t, number } = useLocale();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<{
    kind: DialogKind;
    team: TeamActionTarget;
  } | null>(null);

  function finish(message: MessageKey) {
    setDialog(null);
    showFlash(message);
    if (dialog?.kind === "delete") navigate("/teams", { replace: true });
    else refresh();
  }

  return (
    <>
      <div
        className="admin-rail"
        role="toolbar"
        aria-label={t("admin.rail.title")}
        aria-busy={loading}
      >
        <span className="admin-rail-title">
          <ShieldAlert size={16} aria-hidden="true" />
          {t("admin.rail.title")}
          <small>
            {t("mod.col.alerts")} {number(team.openAlerts)}
          </small>
        </span>
        <div className="admin-rail-actions">
          <TeamActionButtons
            team={team}
            hasCaptain={hasCaptain}
            open={(kind, selected) => setDialog({ kind, team: selected })}
            disabled={loading}
            labels
          />
        </div>
      </div>
      {dialog && (
        <TeamDialog
          kind={dialog.kind}
          team={dialog.team}
          close={() => setDialog(null)}
          done={finish}
          refresh={refresh}
        />
      )}
    </>
  );
}
