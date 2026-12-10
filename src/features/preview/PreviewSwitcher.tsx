import { Link } from "react-router-dom";
import { useLocale, type MessageKey } from "../../i18n";
import { useSession } from "../../app/contexts";
import {
  previewCaptainTeam,
  previewRoleStore,
  resetPreview,
  useModeration,
  useViewerRole,
  type PreviewRole,
} from "./store";
import { findShowcaseTeam } from "../showcase";
import { DemoToggle } from "../../components/DemoToggle";

const options: { role: PreviewRole; key: MessageKey }[] = [
  { role: "guest", key: "preview.guest" },
  { role: "captain", key: "preview.captain" },
  { role: "admin", key: "preview.admin" },
];

export function PreviewSwitcher() {
  const { t } = useLocale();
  const { account } = useSession();
  const role = previewRoleStore.use();
  if (!import.meta.env.DEV || account?.isAdmin) return null;
  return (
    <div
      className="preview-switcher"
      role="group"
      aria-label={t("preview.title")}
    >
      <span className="preview-switcher-title">{t("preview.title")}</span>
      <div className="preview-switcher-options">
        {options.map((option) => (
          <button
            key={option.role}
            className={role === option.role ? "is-active" : ""}
            aria-pressed={role === option.role}
            onClick={() => previewRoleStore.set(option.role)}
          >
            {t(option.key)}
          </button>
        ))}
      </div>
      <DemoToggle compact />
      <button className="link-button" onClick={resetPreview}>
        {t("preview.reset")}
      </button>
    </div>
  );
}

export function CaptainAlertStrip() {
  const { t } = useLocale();
  const role = useViewerRole();
  const moderation = useModeration(previewCaptainTeam);
  const team = findShowcaseTeam(previewCaptainTeam);
  const pending = moderation.alerts.some((alert) => !alert.acknowledged);
  if (role !== "captain" || moderation.deleted || !pending || !team)
    return null;
  return (
    <div className="captain-strip" role="alert">
      <span>{t("alert.strip", { team: moderation.name ?? team.name })}</span>
      <Link to={`/teams/${team.id}`}>{t("alert.view")}</Link>
    </div>
  );
}
