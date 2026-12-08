import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Flag,
  PencilLine,
  ShieldAlert,
  ShieldBan,
  Trash2,
} from "lucide-react";
import type { TeamDetails } from "../../../shared/contracts";
import { ShieldAlertMark } from "../../components/icons/Marks";
import { StatusChip } from "../../components/esports/primitives";
import { Dialog } from "../../components/ui";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";

export function TeamAdminRail({ team }: { team: TeamDetails }) {
  const { t } = useLocale();
  const { account } = useSession();
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!account?.isAdmin) return null;
  return (
    <>
      <aside className="team-admin-rail cgp-enter" aria-label={t("admin.teamRail")}>
        <div className="team-admin-rail-head">
          <ShieldAlertMark className="cgp-mark" />
          <div>
            <StatusChip tone="warn">{t("admin.teamRailBadge")}</StatusChip>
            <strong>{t("admin.teamRailTitle")}</strong>
            <p className="muted">{t("admin.teamRailHelp")}</p>
          </div>
        </div>
        <div className="team-admin-rail-actions">
          <Link
            className="button button-secondary button-small"
            to={`/admin?focus=team&id=${encodeURIComponent(team.id)}`}
          >
            <PencilLine size={15} />
            {t("admin.teamEdit")}
          </Link>
          <Link
            className="button button-secondary button-small"
            to={`/admin?focus=review&id=${encodeURIComponent(team.id)}`}
          >
            <Flag size={15} />
            {t("admin.teamFlag")}
          </Link>
          <Link
            className="button button-secondary button-small"
            to={`/admin?focus=alert&id=${encodeURIComponent(team.id)}`}
          >
            <ShieldAlert size={15} />
            {t("admin.teamAlert")}
          </Link>
          <Link
            className="button button-secondary button-small"
            to={`/admin?focus=ban&id=${encodeURIComponent(team.id)}`}
          >
            <ShieldBan size={15} />
            {t("admin.teamBan")}
          </Link>
          <button
            type="button"
            className="button button-secondary button-small team-admin-danger"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={15} />
            {t("admin.teamDelete")}
          </button>
        </div>
      </aside>
      {confirmDelete ? (
        <Dialog
          title={t("admin.teamDeleteTitle")}
          close={() => setConfirmDelete(false)}
        >
          <p>{t("admin.teamDeleteBody", { name: team.name, tag: team.tag })}</p>
          <p className="muted">{t("admin.teamDeletePack2")}</p>
          <div className="button-row">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setConfirmDelete(false)}
            >
              {t("common.cancel")}
            </button>
            <Link
              className="button"
              to={`/admin?focus=delete&id=${encodeURIComponent(team.id)}`}
              onClick={() => setConfirmDelete(false)}
            >
              {t("admin.teamDeleteContinue")}
            </Link>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
