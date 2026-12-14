import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Alert, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { fetchApi, json } from "../../lib/api";
import { SteamPrivacyLink, SteamStorage } from "../game-accounts/SteamPrivacy";

export function PrivacyContactPage() {
  const { t } = useLocale();
  const { hash, key } = useLocation();
  useEffect(() => {
    const id =
      hash === "#steam" || hash === "#requests" ? hash.slice(1) : "privacy";
    const heading = document.getElementById(id);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView();
  }, [hash, key]);
  return (
    <div className="page-container privacy-page form-stack">
      <h1 id="privacy" tabIndex={-1}>
        {t("privacy.policy")}
      </h1>
      <div className="button-row">
        <SteamPrivacyLink />
        <Link className="text-link" to="#requests">
          {t("privacy.contact")}
        </Link>
      </div>
      <section className="panel form-stack">
        <h2>{t("privacy.accountTitle")}</h2>
        <p>{t("privacy.account")}</p>
        <p>{t("privacy.profile")}</p>
        <h2>{t("privacy.chatTitle")}</h2>
        <p>{t("privacy.chat")}</p>
      </section>
      <SteamPolicy />
      <section className="panel form-stack">
        <h2>{t("privacy.retentionTitle")}</h2>
        <p>{t("privacy.retentionHelp")}</p>
        <p>{t("privacy.records")}</p>
        <p>{t("privacy.backupHelp")}</p>
      </section>
      <PrivacyRequest />
    </div>
  );
}

function SteamPolicy() {
  const { t } = useLocale();
  const [countries, setCountries] = useState<string[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchApi<{ countries: string[] }>("/steam/privacy", {
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted) setCountries(response.countries ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCountries([]);
      });
    return () => controller.abort();
  }, []);
  return (
    <section className="panel form-stack" aria-labelledby="steam">
      <h2 id="steam" tabIndex={-1}>
        {t("privacy.steam.title")}
      </h2>
      <p>{t("privacy.steam.request")}</p>
      <p>{t("privacy.steam.stored")}</p>
      {countries ? (
        <SteamStorage countries={countries} />
      ) : (
        <p>{t("common.loading")}</p>
      )}
      <h3>{t("privacy.steam.publicTitle")}</h3>
      <p>{t("privacy.steam.public")}</p>
      <p>{t("privacy.steam.remove")}</p>
      <h3>{t("privacy.steam.termsTitle")}</h3>
      <p>{t("privacy.steam.source")}</p>
      <p>{t("privacy.steam.warranty")}</p>
      <p>{t("privacy.steam.liability")}</p>
      <a className="text-link" href="https://steamcommunity.com/dev/apiterms">
        {t("privacy.steam.terms")}
      </a>
    </section>
  );
}

function PrivacyRequest() {
  const { t } = useLocale();
  const action = useAction();
  const [kind, setKind] = useState("export");
  const [replyEmail, setReplyEmail] = useState("");
  return (
    <section className="panel form-stack" aria-labelledby="requests">
      <h2 id="requests" tabIndex={-1}>
        {t("privacy.contact")}
      </h2>
      <p>
        {t("privacy.settingsHelp")}{" "}
        <Link className="text-link" to="/account">
          {t("account.title")}
        </Link>
      </p>
      <p>{t("privacy.requestHelp")}</p>
      <p>{t("privacy.requestData")}</p>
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
    </section>
  );
}
