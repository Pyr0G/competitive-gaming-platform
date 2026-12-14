import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Link2 } from "lucide-react";
import type { OwnGameAccount } from "../../../shared/game-accounts";
import { useSession } from "../../app/contexts";
import { Alert, useAction } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { json, RequestError } from "../../lib/api";
import { SteamPrivacyLink, SteamStorage } from "./SteamPrivacy";

function callbackMessage(
  value: string | null,
  linked: boolean,
): MessageKey | null {
  switch (value) {
    case "linked":
      return linked ? "steam.linked" : "steam.invalid";
    case "cancelled":
    case "invalid":
    case "taken":
    case "unavailable":
      return `steam.${value}`;
    default:
      return null;
  }
}

export function SteamCallback({ account }: { account?: OwnGameAccount }) {
  const { t } = useLocale();
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const feedback = useRef<HTMLParagraphElement>(null);
  const [message] = useState(() =>
    callbackMessage(
      new URLSearchParams(search).get("steam"),
      account?.source === "live" &&
        account.verification === "verified" &&
        !account.steamRelinkRequired,
    ),
  );
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (!params.has("steam")) return;
    params.delete("steam");
    navigate({ search: params.toString(), hash }, { replace: true });
    feedback.current?.focus();
  }, [search, hash, navigate]);
  if (!message) return null;
  const success = message === "steam.linked";
  return (
    <p
      ref={feedback}
      tabIndex={-1}
      className={`alert ${success ? "alert-success" : "alert-error"}`}
      role={success ? "status" : "alert"}
    >
      {t(message)}
    </p>
  );
}

export function SteamLink({ countries }: { countries: string[] }) {
  const { t } = useLocale();
  const { request, captureSession } = useSession();
  const action = useAction();
  const [consent, setConsent] = useState(false);
  function start(button: HTMLButtonElement) {
    if (!consent || !countries.length) return;
    void action.run(async () => {
      const current = captureSession();
      const { url } = await request<{ url: string }>(
        "/account/game-accounts/steam/start",
        json("POST", { consent, countries }),
      );
      if (!current() || !button.isConnected) return;
      const target = new URL(url);
      if (
        target.origin !== "https://steamcommunity.com" ||
        target.pathname !== "/openid/login" ||
        target.username ||
        target.password ||
        target.hash
      )
        throw new RequestError("SERVICE_UNAVAILABLE");
      window.location.assign(target.href);
    });
  }
  return (
    <div className="game-account-form steam-link">
      {countries.length > 0 && <p>{t("steam.disclosure")}</p>}
      <SteamStorage countries={countries} />
      <SteamPrivacyLink />
      {countries.length > 0 && (
        <label>
          <input
            type="checkbox"
            autoComplete="off"
            checked={consent}
            disabled={action.busy}
            onChange={(event) => setConsent(event.target.checked)}
          />
          {t("steam.consent")}
        </label>
      )}
      <Alert code={action.error} />
      <button
        type="button"
        className="button"
        disabled={!consent || !countries.length || action.busy}
        onClick={(event) => start(event.currentTarget)}
      >
        <Link2 size={16} aria-hidden="true" />
        {t("steam.start")}
      </button>
    </div>
  );
}
