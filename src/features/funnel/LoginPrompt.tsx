import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LogIn, UserPlus } from "lucide-react";
import { Dialog } from "../../components/ui";
import { useLocale } from "../../i18n";

export function LoginPrompt({
  subject,
  preview,
  close,
}: {
  subject: string;
  preview?: ReactNode;
  close: () => void;
}) {
  const { t } = useLocale();
  return (
    <Dialog title={t("funnel.title")} close={close} className="login-prompt">
      <div className="login-prompt-body">
        {preview && <div className="login-prompt-preview">{preview}</div>}
        <p>{t("funnel.message", { subject })}</p>
        <p className="muted">{t("funnel.saved")}</p>
        <div className="login-prompt-actions">
          <Link to="/login" className="button" onClick={close}>
            <LogIn size={17} />
            {t("auth.login")}
          </Link>
          <Link
            to="/register"
            className="button button-secondary"
            onClick={close}
          >
            <UserPlus size={17} />
            {t("funnel.createAccount")}
          </Link>
        </div>
        <button className="link-button" onClick={close}>
          {t("funnel.keepEditing")}
        </button>
      </div>
    </Dialog>
  );
}
