import { Check } from "lucide-react";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { useLocale } from "../../i18n";
import { useNow } from "../../lib/time";
import { acknowledgeAlert, type TeamAlert } from "./store";

export function AlertBanner({
  teamId,
  alert,
  teamName,
  interactive = true,
}: {
  teamId: string;
  alert: TeamAlert;
  teamName: string;
  interactive?: boolean;
}) {
  const { t, date } = useLocale();
  const now = useNow();
  const deadline = Date.parse(alert.sentAt) + alert.deadlineHours * 3600000;
  const remaining = deadline - now;
  const hours = Math.max(0, Math.floor(remaining / 3600000));
  const minutes = Math.max(0, Math.floor((remaining % 3600000) / 60000));
  return (
    <aside
      className={`alert-banner${alert.acknowledged ? " is-acknowledged" : ""}`}
      role="alert"
    >
      <EsportsIcon name="alert" tone="red" size={56} />
      <div className="alert-banner-copy">
        <span className="alert-banner-eyebrow">
          {t("alert.official", { team: teamName })}
        </span>
        <strong>{alert.message}</strong>
        <small>
          {t("alert.sent", {
            date: date(alert.sentAt, {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          })}
        </small>
      </div>
      <div className="alert-banner-side">
        <span className="alert-deadline">
          {remaining > 0
            ? t("alert.remaining", { hours, minutes })
            : t("alert.expired")}
        </span>
        {interactive && !alert.acknowledged && (
          <button
            className="button button-small"
            onClick={() => acknowledgeAlert(teamId, alert.id)}
          >
            <Check size={15} />
            {t("alert.acknowledge")}
          </button>
        )}
        {alert.acknowledged && (
          <span className="alert-ack">{t("alert.acknowledged")}</span>
        )}
      </div>
    </aside>
  );
}
