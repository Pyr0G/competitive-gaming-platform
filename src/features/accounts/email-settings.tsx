import { useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import type { Account } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { Alert, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json } from "../../lib/api";

export function AccountEmailSettings({ account }: { account: Account }) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const [editing, setEditing] = useState(!account.emailVerified);
  const [password, setPassword] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    void action.run(async () => {
      await request(
        "/account/email/request",
        json("POST", { email, currentPassword: password }),
      );
      setPassword("");
    }, "email.verificationSent");
  }

  return (
    <section
      className="panel security-panel"
      aria-labelledby="account-email-heading"
    >
      <div className="form-section-heading">
        <Mail size={20} />
        <h2 id="account-email-heading">{t("email.settings")}</h2>
      </div>
      {account.emailVerified && (
        <p>
          <strong>{t("email.verified")}</strong>
          <br />
          <span className="user-content">{account.email}</span>
        </p>
      )}
      {editing ? (
        <form className="form-stack" onSubmit={submit}>
          <p className="muted">
            {t(
              account.emailVerified
                ? "email.changeHelp"
                : "email.unverifiedHelp",
            )}
          </p>
          <label>
            {t("auth.email")}
            <input
              name="email"
              type="email"
              autoComplete="email"
              aria-describedby="account-email-privacy"
              maxLength={254}
              required
              defaultValue={account.emailVerified ? "" : account.email}
            />
          </label>
          <small id="account-email-privacy">{t("account.emailPrivate")}</small>
          <label>
            {t("auth.currentPassword")}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <Alert code={action.error} />
          <Alert code={action.success} success />
          <button className="button button-secondary" disabled={action.busy}>
            {t("email.sendVerification")}
          </button>
        </form>
      ) : (
        <button
          className="button button-secondary"
          onClick={() => setEditing(true)}
        >
          {t("email.change")}
        </button>
      )}
    </section>
  );
}
