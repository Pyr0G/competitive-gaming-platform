import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import type { AuthResponse } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { BrandLogo } from "../../components/BrandLogo";
import { Alert, useAction } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { json } from "../../lib/api";
import {
  draftDestination,
  emailDraftRetry,
  rememberEmailDraft,
  takeEmailDraft,
} from "../../lib/drafts";

function AuthCard({
  title,
  description,
  children,
}: {
  title: MessageKey;
  description?: MessageKey;
  children: ReactNode;
}) {
  const { t } = useLocale();
  const navigate = useNavigate();
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !event.isComposing &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        navigate("/");
      }
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [navigate]);
  return (
    <div className="auth-layout">
      <section className="auth-card">
        <Link to="/" className="auth-brand" aria-label={t("nav.home")}>
          <BrandLogo variant="full" />
        </Link>
        <h1>{t(title)}</h1>
        {description && <p className="section-description">{t(description)}</p>}
        {children}
      </section>
    </div>
  );
}

function SubmitButton({ busy, label }: { busy: boolean; label: MessageKey }) {
  const { t } = useLocale();
  return (
    <button className="button full-width" disabled={busy}>
      {busy ? (
        <LoaderCircle size={17} className="spinner" />
      ) : (
        <ArrowUpRight size={17} />
      )}
      {t(label)}
    </button>
  );
}

function usePageRequest() {
  const { request } = useSession();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => active.abort();
  }, []);
  return <T,>(path: string, body: unknown) =>
    request<T>(path, {
      ...json("POST", body),
      signal: controller.current?.signal,
    });
}

export function LoginPage() {
  const { t } = useLocale();
  const { account, authenticate, loginDestination } = useSession();
  const post = usePageRequest();
  const location = useLocation();
  const [params] = useSearchParams();
  const destination = draftDestination(params.get("next"));
  const action = useAction();
  if (account)
    return (
      <Navigate to={loginDestination || destination || "/account"} replace />
    );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void action.run(async () => {
      const result = await post<AuthResponse>("/auth/login", {
        identifier: fields.get("identifier"),
        password: fields.get("password"),
      });
      const resume = result.account
        ? takeEmailDraft(
            result.account,
            location.state?.afterRecovery ? "recovery" : "login",
            destination,
          )
        : undefined;
      authenticate(result, resume);
    });
  }
  return (
    <AuthCard title="auth.welcome" description="auth.loginHelp">
      {location.state?.accountDeleted && (
        <Alert success code="privacySettings.deleted" />
      )}
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("auth.identifier")}
          <input
            name="identifier"
            autoComplete="username"
            required
            maxLength={254}
          />
        </label>
        <label>
          {t("auth.password")}
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <Link
          className="text-link"
          to={
            destination
              ? "/forgot-password?next=" + destination
              : "/forgot-password"
          }
        >
          {t("email.forgot")}
        </Link>
        <Alert code={action.error} />
        <SubmitButton
          busy={action.busy}
          label={action.busy ? "auth.signingIn" : "auth.login"}
        />
      </form>
      <p className="auth-switch">
        {t("auth.needAccount")}{" "}
        <Link to={destination ? "/register?next=" + destination : "/register"}>
          {t("auth.register")}
        </Link>
      </p>
    </AuthCard>
  );
}

export function EmailRequestPage({
  registration = false,
}: {
  registration?: boolean;
}) {
  const { t, language } = useLocale();
  const { account } = useSession();
  const [params] = useSearchParams();
  const destination = draftDestination(params.get("next"));
  const action = useAction();
  const post = usePageRequest();
  if (account && (registration || destination))
    return <Navigate to={destination || "/account"} replace />;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    void action.run(
      async () => {
        rememberEmailDraft(
          registration ? "activation" : "recovery",
          email,
          destination,
        );
        await post(
          registration ? "/auth/register/request" : "/auth/recovery/request",
          { email, language },
        );
      },
      registration ? "email.activationSent" : "email.resetSent",
    );
  }
  return (
    <AuthCard
      title={registration ? "auth.register" : "email.forgot"}
      description={registration ? "auth.registerHelp" : "email.forgotHelp"}
    >
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("auth.email")}
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
        </label>
        <Alert code={action.error} />
        <Alert code={action.success} success />
        <SubmitButton
          busy={action.busy}
          label={
            action.success
              ? "email.resend"
              : registration
                ? "email.sendActivation"
                : "email.sendReset"
          }
        />
      </form>
      <p className="auth-switch">
        {registration && t("auth.haveAccount")}{" "}
        <Link to={destination ? "/login?next=" + destination : "/login"}>
          {t("auth.login")}
        </Link>
      </p>
    </AuthCard>
  );
}

type LinkKind = "activation" | "recovery" | "confirmation";

const linkPages = {
  activation: {
    title: "email.activation",
    help: "email.activateHelp",
    submit: "auth.register",
    retry: "/register",
  },
  recovery: {
    title: "email.reset",
    help: "email.setPassword",
    submit: "email.reset",
    retry: "/forgot-password",
  },
  confirmation: {
    title: "email.confirm",
    help: "email.confirmHelp",
    submit: "email.confirm",
    retry: "/account",
  },
} as const;

export function EmailLinkPage({ kind }: { kind: LinkKind }) {
  const { t, preferences, language, locale } = useLocale();
  const { account, authenticate, refreshSession, logout } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const post = usePageRequest();
  const action = useAction();
  const token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
  const complete = !location.hash && location.state?.completed === kind;
  const page = linkPages[kind];
  function signIntoRecoveredAccount() {
    void action.run(() =>
      logout(() =>
        navigate("/login", { replace: true, state: { afterRecovery: true } }),
      ),
    );
  }
  if (complete)
    return (
      <AuthCard title={page.title}>
        <Alert
          success
          code={kind === "recovery" ? "email.passwordReset" : "email.confirmed"}
        />
        {kind === "recovery" && account && (
          <>
            <Alert code={action.error} />
            <button
              className="button full-width"
              disabled={action.busy}
              onClick={signIntoRecoveredAccount}
            >
              {t("email.switchAccount", { username: account.username })}
            </button>
          </>
        )}
        <p className="auth-switch">
          <Link
            to={account ? "/account" : "/login"}
            state={{ afterRecovery: kind === "recovery" }}
          >
            {t(account ? "account.title" : "auth.login")}
          </Link>
        </p>
      </AuthCard>
    );
  if (!/^[a-f0-9]{64}$/.test(token) || action.error === "INVALID_EMAIL_TOKEN") {
    const next = kind === "confirmation" ? undefined : emailDraftRetry(kind);
    return (
      <AuthCard title={page.title}>
        <Alert code="INVALID_EMAIL_TOKEN" />
        <p className="auth-switch">
          <Link to={next ? page.retry + "?next=" + next : page.retry}>
            {t(
              kind === "confirmation" ? "account.title" : "email.requestAgain",
            )}
          </Link>
        </p>
      </AuthCard>
    );
  }
  if (kind === "activation" && account)
    return (
      <AuthCard title={page.title} description="email.alreadySignedIn">
        <p className="auth-switch">
          <Link to="/account">{t("account.title")}</Link>
        </p>
      </AuthCard>
    );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = fields.get("password");
    const passwordConfirmation = fields.get("passwordConfirmation");
    if (password !== passwordConfirmation) {
      action.setError("password_mismatch");
      return;
    }
    void action.run(async () => {
      if (kind === "activation") {
        const result = await post<AuthResponse>("/auth/register", {
          token,
          email: fields.get("email"),
          username: fields.get("username"),
          password,
          passwordConfirmation,
          language,
          locale,
          timeZone:
            preferences.timeZone ||
            Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        const destination = result.account
          ? takeEmailDraft(result.account, "activation")
          : undefined;
        authenticate(result, destination);
        navigate(destination || "/account", { replace: true });
        return;
      }
      if (kind === "recovery") {
        await post("/auth/recovery/confirm", {
          token,
          password,
          passwordConfirmation,
        });
      } else {
        await post("/account/email/confirm", { token });
      }
      navigate(location.pathname, {
        replace: true,
        state: { completed: kind },
      });
      await refreshSession();
    });
  }
  return (
    <AuthCard title={page.title} description={page.help}>
      <form className="form-stack" onSubmit={submit}>
        {kind === "activation" && (
          <>
            <label>
              {t("auth.email")}
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </label>
            <label>
              {t("auth.username")}
              <input name="username" autoComplete="username" required />
              <small>{t("auth.usernameHint")}</small>
            </label>
          </>
        )}
        {kind !== "confirmation" && (
          <>
            <label>
              {t(kind === "recovery" ? "auth.newPassword" : "auth.password")}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                pattern="[\s\S]{8,128}"
                required
              />
              <small>{t("auth.passwordHint")}</small>
            </label>
            <label>
              {t("auth.confirm")}
              <input
                name="passwordConfirmation"
                type="password"
                autoComplete="new-password"
                pattern="[\s\S]{8,128}"
                required
              />
            </label>
          </>
        )}
        {action.error === "password_mismatch" ? (
          <p role="alert" className="alert alert-error">
            {t("auth.mismatch")}
          </p>
        ) : (
          <Alert code={action.error} />
        )}
        <SubmitButton busy={action.busy} label={page.submit} />
      </form>
    </AuthCard>
  );
}
