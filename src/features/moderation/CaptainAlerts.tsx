import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { useSession } from "../../app/contexts";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { useLocale } from "../../i18n";
import type { TeamAlertRecord } from "../../../shared/moderation";
import { acknowledgeAlert, fetchMyAlerts } from "./api";

const refreshInterval = 60000;

export function CaptainAlerts() {
  const { t, date } = useLocale();
  const { account, request } = useSession();
  const [alerts, setAlerts] = useState<TeamAlertRecord[]>([]);
  const accountId = account?.id;
  const load = useCallback(async () => {
    try {
      const result = await fetchMyAlerts(request);
      setAlerts(result.alerts.filter((alert) => !alert.acknowledgedAt));
    } catch {
      setAlerts([]);
    }
  }, [request]);
  useEffect(() => {
    if (!accountId) return;
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), refreshInterval);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [accountId, load]);
  const current = accountId ? alerts[0] : undefined;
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
            void acknowledgeAlert(request, current.id)
              .then(load)
              .catch(() => undefined)
          }
        >
          <Check size={15} />
          {t("mod.captain.acknowledge")}
        </button>
      </div>
    </aside>
  );
}
