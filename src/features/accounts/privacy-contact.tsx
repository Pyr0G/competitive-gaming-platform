import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { fetchApi, json } from "../../lib/api";

export function PrivacyContactPage() {
  const { t } = useLocale();
  const action = useAction();
  const [kind, setKind] = useState("export");
  const [replyEmail, setReplyEmail] = useState("");
  return (
    <section className="panel form-stack">
      <h1>{t("privacy.contact")}</h1>
      <p>
        {t("privacy.settingsHelp")}{" "}
        <Link to="/account">{t("account.title")}</Link>
      </p>
      <p>{t("privacy.requestHelp")}</p>
      {action.success ? (
        <Alert success code={action.success} />
      ) : (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void action.run(async () => {
              await fetchApi(
                "/privacy/requests",
                json("POST", { kind, replyEmail }),
              );
              setReplyEmail("");
            }, "privacy.contactSent");
          }}
        >
          <label>
            {t("privacy.kind")}
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="export">{t("privacy.exportRequest")}</option>
              <option value="deletion">{t("privacy.deleteRequest")}</option>
              <option value="access">{t("privacy.accessRequest")}</option>
            </select>
          </label>
          <label>
            {t("privacy.replyEmail")}
            <input
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={replyEmail}
              onChange={(event) => setReplyEmail(event.target.value)}
            />
          </label>
          <Alert code={action.error} />
          <button className="button" disabled={action.busy}>
            {t("privacy.contactSend")}
          </button>
        </form>
      )}
      <h2>{t("privacy.retentionTitle")}</h2>
      <p>{t("privacy.retentionHelp")}</p>
      <p>{t("privacy.backupHelp")}</p>
    </section>
  );
}
