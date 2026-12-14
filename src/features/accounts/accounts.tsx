import {
  createContext,
  useContext,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Bell,
  Gamepad2,
  Globe2,
  Shield,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { Account } from "../../../shared/contracts";
import { json } from "../../lib/api";
import { useLocale, type MessageKey, type Preferences } from "../../i18n";
import { useSession } from "../../app/contexts";
import { Avatar, Alert, useAction } from "../../components/ui";
import { AccountEmailSettings } from "./email-settings";
import { AccountPrivacySettings } from "./privacy-settings";
import { FlagSelect, flagRegions } from "../../components/FlagSelect";
import { GamingProfileForm } from "../players/gaming";
import { FaceitSettings } from "../players/faceit";
import { GameAccountsPanel } from "../extensions/game-accounts";
import { NotificationSettings } from "./notification-settings";

const settingsSections = [
  {
    id: "profile",
    icon: UserRound,
    key: "settings.profile",
    help: "settings.profileHelp",
  },
  {
    id: "game-accounts",
    icon: Gamepad2,
    key: "settings.gameAccounts",
    help: "settings.gameAccountsHelp",
  },
  {
    id: "security",
    icon: Shield,
    key: "settings.security",
    help: "settings.securityHelp",
  },
  {
    id: "notifications",
    icon: Bell,
    key: "settings.notifications",
    help: "settings.notificationsHelp",
  },
] as const satisfies readonly {
  id: string;
  icon: LucideIcon;
  key: MessageKey;
  help: MessageKey;
}[];

type PreferenceEdits = {
  saved: Preferences;
  markSaved: (preferences: Preferences) => void;
};
const PreferenceEditsContext = createContext<PreferenceEdits>(null!);

export function AccountPreferencesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { preferences } = useLocale();
  const [saved, markSaved] = useState(preferences);
  return (
    <PreferenceEditsContext.Provider value={{ saved, markSaved }}>
      {children}
    </PreferenceEditsContext.Provider>
  );
}

export function LocaleSettings() {
  const { t, locale, preferences, setPreferences } = useLocale();
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const timeZones = Intl.supportedValuesOf("timeZone");
  function change(key: keyof Preferences, value: string) {
    setPreferences({ ...preferences, [key]: value });
  }
  return (
    <div className="form-stack locale-settings">
      <p className="muted">{t("locale.help")}</p>
      <FlagSelect
        label={t("locale.language")}
        value={preferences.language}
        onChange={(value) => change("language", value)}
        options={[
          { value: "", label: t("locale.automatic") },
          { value: "en", label: t("locale.english"), flag: "GB", lang: "en" },
          { value: "pl", label: t("locale.polish"), flag: "PL", lang: "pl" },
        ]}
      />
      <FlagSelect
        label={t("locale.region")}
        value={preferences.region}
        onChange={(value) => change("region", value)}
        options={[
          { value: "", label: t("locale.automatic") },
          ...(preferences.region && !flagRegions.includes(preferences.region)
            ? [
                {
                  value: preferences.region,
                  label: names.of(preferences.region) || preferences.region,
                },
              ]
            : []),
          ...flagRegions.map((region) => ({
            value: region,
            label: names.of(region) || region,
            flag: region,
          })),
        ]}
      />
      <label>
        {t("locale.timezone")}
        <select
          aria-label={t("locale.timezone")}
          value={preferences.timeZone}
          onChange={(event) => change("timeZone", event.target.value)}
        >
          <option value="">{t("locale.automatic")}</option>
          {preferences.timeZone &&
            !timeZones.includes(preferences.timeZone) && (
              <option value={preferences.timeZone}>
                {preferences.timeZone}
              </option>
            )}
          {timeZones.map((zone) => (
            <option value={zone} key={zone}>
              {zone.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
      <small className="muted">{t("locale.saved")}</small>
    </div>
  );
}

export function AccountPage() {
  const { account, request, updateAccount, authenticate, captureSession } =
    useSession();
  const { t, preferences, locale, language } = useLocale();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [username, setUsername] = useState<string | null>(null);
  const [bio, setBio] = useState<string | null>(null);
  const timeZone =
    preferences.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { saved: savedPreferences, markSaved } = useContext(
    PreferenceEditsContext,
  );
  const [password, setPassword] = useState({
    current: "",
    next: "",
    confirm: "",
  });
  const profile = useAction();
  const security = useAction();
  function save(event: FormEvent) {
    event.preventDefault();
    void profile.run(async () => {
      const isCurrentSession = captureSession();
      const changes = {
        username: username ?? undefined,
        bio: bio ?? undefined,
        language:
          preferences.language !== savedPreferences.language
            ? language
            : undefined,
        locale:
          preferences.region !== savedPreferences.region ||
          preferences.language !== savedPreferences.language
            ? locale
            : undefined,
        timeZone:
          preferences.timeZone !== savedPreferences.timeZone
            ? timeZone
            : undefined,
      };
      const result = await request<{ account: Account }>(
        "/account",
        json("PATCH", changes),
      );
      if (!isCurrentSession()) return;
      const saved = result.account;
      updateAccount({
        id: saved.id,
        ...(changes.username !== undefined && { username: saved.username }),
        ...(changes.bio !== undefined && { bio: saved.bio }),
        ...(changes.language !== undefined && { language: saved.language }),
        ...(changes.locale !== undefined && { locale: saved.locale }),
        ...(changes.timeZone !== undefined && { timeZone: saved.timeZone }),
      });
      setUsername((current) => (current === username ? null : current));
      setBio((current) => (current === bio ? null : current));
      markSaved(preferences);
    }, "common.saved");
  }
  function changePassword(event: FormEvent) {
    event.preventDefault();
    if (password.next !== password.confirm) {
      security.setError("password_mismatch");
      return;
    }
    void security.run(async () => {
      const isCurrentSession = captureSession();
      await request(
        "/account/password",
        json("POST", {
          currentPassword: password.current,
          password: password.next,
          passwordConfirmation: password.confirm,
        }),
      );
      if (!isCurrentSession()) return;
      setPassword({ current: "", next: "", confirm: "" });
      authenticate({ account: null, csrfToken: null });
      navigate("/login");
    });
  }
  return (
    <div className="page-container account-page settings-page">
      <header className="settings-hero">
        <Avatar name={account!.username} large />
        <div>
          <span className="section-eyebrow">
            <span className="accent-line" />
            {t("settings.eyebrow")}
          </span>
          <h1>{t("account.title")}</h1>
          <Link className="text-link" to={`/players/${account!.id}`}>
            {t("account.publicProfile")}
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t("settings.nav")}>
          {settingsSections.map(({ id, icon: Icon, key, help }) => (
            <a
              key={id}
              href={`#settings-${id}`}
              className={hash === `#settings-${id}` ? "is-active" : ""}
              aria-current={hash === `#settings-${id}` ? "true" : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              <span>
                <strong>{t(key)}</strong>
                <small>{t(help)}</small>
              </span>
            </a>
          ))}
        </nav>
        <div className="settings-sections">
          <section id="settings-profile" className="settings-section">
            <SettingsHeading icon={UserRound} title="settings.profile" />
            <div className="panel">
              <div className="profile-heading">
                <Avatar name={account!.username} large />
                <div>
                  <h2>{account!.username}</h2>
                  <small className="muted">{t("account.profile")}</small>
                </div>
              </div>
              <form className="form-stack" onSubmit={save}>
                <label>
                  {t("auth.username")}
                  <input
                    required
                    minLength={3}
                    maxLength={24}
                    autoComplete="username"
                    value={username ?? account!.username}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                  <small>{t("account.usernameHelp")}</small>
                </label>
                <label>
                  {t("account.bio")}
                  <textarea
                    rows={5}
                    maxLength={500}
                    value={bio ?? account!.bio}
                    onChange={(event) => setBio(event.target.value)}
                  />
                  <small>{t("account.bioHint")}</small>
                </label>
                <div className="form-section-heading">
                  <Globe2 size={19} />
                  <h3>{t("account.preferences")}</h3>
                </div>
                <LocaleSettings />
                <Alert code={profile.error} />
                <Alert success code={profile.success} />
                <button className="button" disabled={profile.busy}>
                  {t(profile.busy ? "common.saving" : "common.save")}
                </button>
              </form>
            </div>
          </section>
          <section id="settings-game-accounts" className="settings-section">
            <SettingsHeading icon={Gamepad2} title="settings.gameAccounts" />
            <GameAccountsPanel />
            <FaceitSettings />
            <GamingProfileForm />
          </section>
          <section id="settings-security" className="settings-section">
            <SettingsHeading icon={Shield} title="settings.security" />
            <AccountEmailSettings
              key={account!.email + account!.emailVerified}
              account={account!}
            />
            <section className="panel security-panel">
              <div className="form-section-heading">
                <Shield size={20} />
                <h2>{t("account.security")}</h2>
              </div>
              <h3>{t("account.changePassword")}</h3>
              <p className="muted">{t("account.passwordHelp")}</p>
              <form className="form-stack" onSubmit={changePassword}>
                <label>
                  {t("auth.currentPassword")}
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password.current}
                    onChange={(event) =>
                      setPassword({ ...password, current: event.target.value })
                    }
                  />
                </label>
                <label>
                  {t("auth.newPassword")}
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    pattern="[\s\S]{8,128}"
                    value={password.next}
                    onChange={(event) =>
                      setPassword({ ...password, next: event.target.value })
                    }
                  />
                  <small>{t("auth.passwordHint")}</small>
                </label>
                <label>
                  {t("auth.confirm")}
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    pattern="[\s\S]{8,128}"
                    value={password.confirm}
                    onChange={(event) =>
                      setPassword({ ...password, confirm: event.target.value })
                    }
                  />
                </label>
                {security.error === "password_mismatch" ? (
                  <p role="alert" className="alert alert-error">
                    {t("auth.mismatch")}
                  </p>
                ) : (
                  <Alert code={security.error} />
                )}
                <button
                  className="button button-secondary"
                  disabled={security.busy}
                >
                  {t("account.changePassword")}
                </button>
              </form>
            </section>
            <AccountPrivacySettings />
          </section>
          <section id="settings-notifications" className="settings-section">
            <SettingsHeading icon={Bell} title="settings.notifications" />
            <div className="panel">
              <NotificationSettings />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function SettingsHeading({
  icon: Icon,
  title,
}: {
  icon: LucideIcon;
  title: MessageKey;
}) {
  const { t } = useLocale();
  return (
    <h2 className="settings-heading">
      <Icon size={20} aria-hidden="true" />
      {t(title)}
    </h2>
  );
}
