import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { useChat, useSession } from "../../app/contexts";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { useLocale } from "../../i18n";
import { acknowledgeAlert } from "./api";

export function CaptainAlerts() {
  const { t, date } = useLocale();
  const { request } = useSession();
  const { teamAlerts: alerts, refresh } = useChat();
  const current = alerts[0];
  if (!current) return null;
  return (
    <aside className="captain-alert" role="alert">
      <EsportsIcon name="alert" tone="red" size={44} />
      <div className="captain-alert-copy">
        <span className="alert-banner-eyebrow">
          {t("mod.captain.title", { team: current.teamName })}
        </span>
        <strong>{current.message}</strong>
        <small>
          {t("mod.captain.deadline", {
            date: date(current.deadlineAt, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          })}
          {alerts.length > 1 &&
            ` · ${t("mod.captain.more", { count: alerts.length - 1 })}`}
        </small>
      </div>
      <div className="captain-alert-actions">
        <Link
          to={`/teams/${current.teamId}`}
          className="button button-secondary button-small"
        >
          {t("mod.captain.view")}
        </Link>
        <button
          className="button button-small"
          onClick={() =>
            void acknowledgeAlert(request, current.id).then(refresh, refresh)
          }
        >
          <Check size={15} />
          {t("mod.captain.acknowledge")}
        </button>
      </div>
    </aside>
  );
}
