import { Mail, MessageCircle, ShieldAlert } from "lucide-react";
import { useLocale } from "../../i18n";
import { createLocalStore } from "../../lib/local-store";

export type NotificationPreferences = { unreadBadge: boolean };

export const notificationStore = createLocalStore<NotificationPreferences>(
  "cgp.notifications",
  { unreadBadge: true },
);

export function useUnreadBadge() {
  return notificationStore.use().unreadBadge !== false;
}

export function NotificationSettings() {
  const { t } = useLocale();
  const unreadBadge = useUnreadBadge();
  return (
    <div className="settings-list">
      <label className="settings-row">
        <MessageCircle size={20} aria-hidden="true" />
        <span>
          <strong>{t("settings.notify.badge")}</strong>
          <small>{t("settings.notify.badgeHelp")}</small>
        </span>
        <input
          type="checkbox"
          className="switch"
          checked={unreadBadge}
          onChange={(event) =>
            notificationStore.set({ unreadBadge: event.target.checked })
          }
        />
      </label>
      <div className="settings-row">
        <ShieldAlert size={20} aria-hidden="true" />
        <span>
          <strong>{t("settings.notify.alerts")}</strong>
          <small>{t("settings.notify.alertsHelp")}</small>
        </span>
        <span className="settings-pill">{t("settings.notify.always")}</span>
      </div>
      <div className="settings-row">
        <Mail size={20} aria-hidden="true" />
        <span>
          <strong>{t("settings.notify.email")}</strong>
          <small>{t("settings.notify.emailHelp")}</small>
        </span>
        <span className="settings-pill">{t("settings.notify.always")}</span>
      </div>
      <p className="muted">{t("settings.notify.device")}</p>
    </div>
  );
}
