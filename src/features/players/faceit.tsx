import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router-dom";
import type {
  Account,
  AuthResponse,
  FaceitProfile,
} from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { Alert, Dialog, useAction } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { json, RequestError } from "../../lib/api";

export function FaceitDetails({
  faceit,
  children,
}: {
  faceit: FaceitProfile | null;
  children?: ReactNode;
}) {
  const { t, date, number } = useLocale();
  let level = t("faceit.unknown");
  if (faceit?.level != null) level = number(faceit.level);
  else if (faceit?.status === "current") level = t("faceit.noLevel");

  return (
    <section className="faceit-section" aria-labelledby="faceit-title">
      <div className="profile-gaming-heading">
        <h2 id="faceit-title">{t("faceit.title")}</h2>
        {faceit && <span className="status-pill">{t("faceit.badge")}</span>}
      </div>
      <dl className="gaming-facts">
        {faceit?.nickname && (
          <div>
            <dt>{t("faceit.nickname")}</dt>
            <dd>{faceit.nickname}</dd>
          </div>
        )}
        <div>
          <dt>{t("faceit.level")}</dt>
          <dd>{level}</dd>
        </div>
      </dl>
      {faceit && (
        <div className="faceit-updated muted">
          {faceit.status !== "current" && <p>{t(`faceit.${faceit.status}`)}</p>}
          {faceit.checkedAt && (
            <p>
              {t("faceit.checked", {
                date: date(faceit.checkedAt, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </p>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

function callbackMessage(
  value: string | null,
  linked: boolean,
): MessageKey | null {
  switch (value) {
    case "linked":
      return linked ? "faceit.connected" : null;
    case "cancelled":
    case "conflict":
    case "invalid":
    case "unavailable":
      return `faceit.callback.${value}`;
    default:
      return null;
  }
}

export function FaceitSettings() {
  const { account, request, updateAccount, captureSession } = useSession();
  const { t } = useLocale();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState(() =>
    callbackMessage(params.get("faceit"), Boolean(account?.faceit)),
  );
  const [unlinkTarget, setUnlinkTarget] = useState<string | null>(null);
  const confirming = unlinkTarget !== null;
  const [password, setPassword] = useState("");
  const passwordInput = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const linkButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const action = useAction();
  useEffect(() => {
    if (wasConfirming.current && !confirming) {
      const target = linkButton.current;
      (target && !target.disabled ? target : panel.current)?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  useEffect(() => {
    if (!params.has("faceit")) return;
    const next = new URLSearchParams(params);
    next.delete("faceit");
    setParams(next, { replace: true, preventScrollReset: true });
    panel.current?.focus();
  }, [params, setParams]);
  if (!account) return null;
  const { id, faceit, faceitLinkAvailable } = account;

  function connect() {
    setNotice(null);
    void action.run(async () => {
      const current = captureSession();
      const { authorizationUrl } = await request<{ authorizationUrl: string }>(
        "/account/faceit/link",
        json("POST"),
      );
      if (!current()) return;
      const target = new URL(authorizationUrl);
      if (
        target.origin !== "https://accounts.faceit.com" ||
        target.username ||
        target.password
      )
        throw new RequestError("FACEIT_UNAVAILABLE");
      window.location.assign(target.href);
    });
  }

  function refresh() {
    setNotice(null);
    void action.run(async () => {
      const current = captureSession();
      const result = await request<Pick<Account, "faceit">>(
        "/account/faceit/refresh",
        json("POST"),
      );
      if (!current()) return;
      updateAccount({ id, faceit: result.faceit });
      if (!result.faceit) {
        setNotice("faceit.disconnected");
        return;
      }
      setNotice(
        result.faceit.status === "current"
          ? "faceit.refreshed"
          : "faceit.refreshFailed",
      );
    });
  }

  function unlink(event: FormEvent) {
    event.preventDefault();
    if (!unlinkTarget) return;
    void action.run(async () => {
      const current = captureSession();
      try {
        await request(
          "/account/faceit/unlink",
          json("POST", { currentPassword: password, linkId: unlinkTarget }),
        );
      } catch (failure) {
        if (!current()) return;
        if (
          failure instanceof RequestError &&
          failure.code === "INVALID_CREDENTIALS"
        )
          throw new RequestError("PASSWORD_INCORRECT");
        if (
          failure instanceof RequestError &&
          failure.code === "FACEIT_LINK_CHANGED"
        ) {
          setPassword("");
          setUnlinkTarget(null);
          const result = await request<AuthResponse>("/auth/me");
          if (!current() || result.account?.id !== id) return;
          updateAccount({ id, faceit: result.account.faceit });
        }
        throw failure;
      }
      if (!current()) return;
      setPassword("");
      setUnlinkTarget(null);
      updateAccount({ id, faceit: null });
      setNotice("faceit.disconnected");
    });
  }

  function close() {
    if (action.busy) return;
    setUnlinkTarget(null);
    setPassword("");
    action.setError("");
  }

  return (
    <div className="panel" tabIndex={-1} ref={panel}>
      <FaceitDetails faceit={faceit}>
        {!faceit && (
          <p className="muted">
            {t(faceitLinkAvailable ? "faceit.publicHelp" : "faceit.disabled")}
          </p>
        )}
        {!confirming && <Alert code={action.error} />}
        {notice && <p role="status">{t(notice)}</p>}
        <div className="button-row faceit-actions">
          {faceit ? (
            <>
              <button
                type="button"
                className="button button-secondary"
                disabled={action.busy}
                onClick={refresh}
              >
                {t("common.refresh")}
              </button>
              <button
                type="button"
                className="text-button"
                ref={linkButton}
                disabled={action.busy}
                onClick={() => {
                  setNotice(null);
                  action.setError("");
                  setUnlinkTarget(faceit.linkId);
                }}
              >
                {t("faceit.unlink")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button"
              ref={linkButton}
              disabled={action.busy || !faceitLinkAvailable}
              onClick={connect}
            >
              {t("faceit.connect")}
            </button>
          )}
        </div>
      </FaceitDetails>
      {confirming && (
        <Dialog
          title={t("faceit.unlink")}
          close={close}
          initialFocus={passwordInput}
        >
          <form className="form-stack" onSubmit={unlink}>
            <p>{t("faceit.unlinkHelp")}</p>
            <label>
              {t("faceit.password")}
              <input
                ref={passwordInput}
                type="password"
                autoComplete="current-password"
                maxLength={256}
                required
                disabled={action.busy}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <Alert code={action.error} />
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={action.busy}
                onClick={close}
              >
                {t("common.cancel")}
              </button>
              <button className="button" disabled={action.busy}>
                {t("faceit.unlink")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
