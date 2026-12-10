import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "../../app/contexts";
import { Alert, Dialog, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { accountArchive } from "../../lib/account-export";
import { json } from "../../lib/api";

export function AccountPrivacySettings() {
  const { t } = useLocale();
  const { account, request, captureSession, authenticate } = useSession();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"export" | "delete" | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const deletionSummary = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const action = useAction();
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!dialog) opener.current?.focus();
  }, [dialog]);

  function open(next: "export" | "delete", button: HTMLButtonElement) {
    opener.current = button;
    setDownloaded(false);
    action.setError("");
    setDialog(next);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentPassword = passwordInput.current!.value;
    const isCurrentSession = captureSession();
    void action.run(async () => {
      if (dialog === "delete") {
        await request(
          "/account/privacy/delete",
          json("POST", { currentPassword, confirm: true }),
        );
        if (isCurrentSession()) {
          authenticate({ account: null, csrfToken: null });
          navigate("/login", {
            replace: true,
            state: { accountDeleted: true },
          });
        }
        return;
      }
      const controller = new AbortController();
      pending.current = controller;
      try {
        const archive = await accountArchive(
          request,
          currentPassword,
          controller.signal,
        );
        if (!isCurrentSession() || controller.signal.aborted) return;
        const url = URL.createObjectURL(archive);
        const link = document.createElement("a");
        link.href = url;
        link.download = "cgp-account.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setDownloaded(true);
        setDialog(null);
      } finally {
        pending.current = null;
      }
    });
  }
  function close() {
    if (action.busy && dialog === "delete") return;
    pending.current?.abort();
    setDialog(null);
  }

  return (
    <section
      className="panel security-panel"
      aria-labelledby="account-privacy-heading"
    >
      <h2 id="account-privacy-heading">{t("privacySettings.title")}</h2>
      <p className="muted">{t("privacySettings.info")}</p>
      <div className="button-row">
        <button
          className="button button-secondary"
          onClick={(event) => open("export", event.currentTarget)}
          disabled={action.busy}
        >
          {t("privacySettings.export")}
        </button>
        <button
          className="text-button"
          onClick={(event) => open("delete", event.currentTarget)}
          disabled={action.busy}
        >
          {t("privacySettings.delete")}
        </button>
      </div>
      {downloaded && <Alert success code="privacySettings.downloaded" />}
      <Link className="text-link" to="/privacy">
        {t("privacySettings.policy")}
      </Link>
      {dialog && (
        <Dialog
          title={t(
            dialog === "delete"
              ? "privacySettings.delete"
              : "privacySettings.export",
          )}
          close={close}
          initialFocus={dialog === "delete" ? deletionSummary : passwordInput}
        >
          <form className="form-stack" onSubmit={submit}>
            {dialog === "delete" ? (
              <>
                <p ref={deletionSummary} tabIndex={-1}>
                  {t("privacySettings.identity", {
                    username: account!.username,
                  })}
                </p>
                <p>{t("privacySettings.chat")}</p>
                <p>{t("privacySettings.teams")}</p>
                <p>
                  <strong>{t("privacySettings.beforeDelete")}</strong>
                </p>
              </>
            ) : (
              <p>{t("privacySettings.exportHelp")}</p>
            )}
            <label>
              {t("auth.currentPassword")}
              <input
                ref={passwordInput}
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                disabled={action.busy}
              />
            </label>
            <Alert code={action.error} />
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                onClick={close}
                disabled={action.busy && dialog === "delete"}
              >
                {t("common.cancel")}
              </button>
              <button
                className={
                  dialog === "delete" ? "button button-danger" : "button"
                }
                disabled={action.busy}
              >
                {t(
                  dialog === "delete"
                    ? "privacySettings.confirm"
                    : "privacySettings.export",
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
