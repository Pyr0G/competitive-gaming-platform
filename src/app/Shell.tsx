import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  CircleHelp,
  Globe2,
  House,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  Search,
  Settings,
  Shield,
  Trophy,
  Users,
  UserRound,
  UserRoundSearch,
  ChartNoAxesColumnIncreasing,
  type LucideIcon,
} from "lucide-react";
import { useLocale, type MessageKey } from "../i18n";
import { BrandLogo } from "../components/BrandLogo";
import { useSession, useChat } from "./contexts";
import {
  Avatar,
  Dialog,
  Alert,
  useAction,
  Loading,
  RequireAccount,
} from "../components/ui";
import { AccountPage, LocaleSettings } from "../features/accounts/accounts";
import {
  LoginPage,
  EmailRequestPage,
  EmailLinkPage,
} from "../features/accounts/auth-pages";
import { SearchPanel } from "../features/search/search";
import { PrivacyContactPage } from "../features/accounts/privacy-contact";
import { UnreadConversations } from "../features/chat/UnreadConversations";
import { ProfilePage } from "../features/players/profile";
import { AdminPage } from "../features/admin/admin";
import { GuidePage } from "../features/guide/guide";
import { DesignPage } from "../features/design/design";
import { HomePage } from "../features/home/home";
import { competitionRoutes } from "../features/extensions/competition";
import {
  ModerationHost,
  moderationRoutes,
} from "../features/extensions/moderation";
import { FlashHost } from "../components/Flash";
import { useUnreadBadge } from "../features/accounts/notification-settings";
import {
  CaptainAlertStrip,
  PreviewSwitcher,
} from "../features/preview/PreviewSwitcher";
import { NewsArticlePage } from "../features/news/article";
import { RankingsPage } from "../features/rankings/rankings";
import { RecruitmentPage } from "../features/recruitment/recruitment";
import { TeamPage, TeamsPage } from "../features/teams/teams";
import { TournamentsPage } from "../features/tournaments/tournaments";

type NavigationItem = {
  key: MessageKey;
  icon: LucideIcon;
  to: string;
  end?: boolean;
};

const navigationItems: NavigationItem[] = [
  { key: "nav.home", icon: House, to: "/", end: true },
  { key: "nav.tournaments", icon: Trophy, to: "/tournaments" },
  { key: "nav.teams", icon: Users, to: "/teams" },
  { key: "nav.rankings", icon: ChartNoAxesColumnIncreasing, to: "/rankings" },
  { key: "nav.recruitment", icon: UserRoundSearch, to: "/recruitment" },
  { key: "nav.guide", icon: BookOpen, to: "/guide" },
];

const adminNavigationItem: NavigationItem = {
  key: "nav.admin",
  icon: Shield,
  to: "/admin",
};

function useNavigationItems() {
  const { account } = useSession();
  return account?.isAdmin
    ? [...navigationItems, adminNavigationItem]
    : navigationItems;
}
export function Navigation({ close }: { close?: () => void }) {
  const { t } = useLocale();
  const items = useNavigationItems();
  return (
    <>
      <Link to="/" className="brand" onClick={close} aria-label={t("nav.home")}>
        <BrandLogo variant="wordmark" />
      </Link>
      <nav aria-label={t("nav.main")} className="navigation">
        {items.map(({ key, icon: Icon, to, end }) => (
          <NavLink key={key} to={to} end={end} onClick={close}>
            <Icon size={19} />
            <span>{t(key)}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}

function SiteNavigation() {
  const { t } = useLocale();
  const items = useNavigationItems();
  return (
    <nav aria-label={t("nav.main")} className="site-nav">
      {items.map(({ key, icon: Icon, to, end }) => (
        <NavLink key={key} to={to} end={end}>
          <Icon size={16} aria-hidden="true" />
          <span>{t(key)}</span>
        </NavLink>
      ))}
    </nav>
  );
}
export function Shell() {
  const { t } = useLocale();
  const { account, logout, loading } = useSession();
  const chat = useChat();
  const unreadBadge = useUnreadBadge();
  const [search, setSearch] = useState(false);
  const [locale, setLocale] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const searchContainer = useRef<HTMLDivElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const action = useAction();
  const location = useLocation();
  useEffect(() => {
    if (!navigation) return;
    const trigger = navigationTrigger.current;
    document.body.classList.add("nav-open");
    return () => {
      document.body.classList.remove("nav-open");
      trigger?.focus();
    };
  }, [navigation]);
  useEffect(() => {
    function outside(event: PointerEvent) {
      const menu = accountMenu.current;
      if (
        menu?.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      ) {
        menu.open = false;
      }
    }
    function escape(event: KeyboardEvent) {
      const menu = accountMenu.current;
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        menu?.open &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !navigation &&
        (event.metaKey || event.ctrlKey) &&
        event.key === "k"
      ) {
        event.preventDefault();
        setSearch((value) => !value);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [navigation]);
  return (
    <div className="app-shell">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        {t("nav.skip")}
      </a>
      <div className="workspace">
        <header className="site-header">
          <div className="site-header-inner">
            <button
              ref={navigationTrigger}
              className="icon-button site-burger"
              onClick={() => setNavigation(true)}
              aria-label={t("nav.menu")}
              aria-expanded={navigation}
              aria-haspopup="dialog"
            >
              <Menu size={22} />
            </button>
            <Link to="/" className="site-brand" aria-label={t("nav.home")}>
              <BrandLogo variant="mark" />
              <span className="site-brand-name">{t("app.title")}</span>
            </Link>
            <SiteNavigation />
            <div className="site-search" ref={searchContainer}>
              <button
                className={`search-trigger${search ? " is-open" : ""}`}
                onClick={() => setSearch((value) => !value)}
                aria-expanded={search}
                aria-label={t("search.label")}
              >
                <Search size={18} />
                <span>{t("search.placeholder")}</span>
                <kbd>Ctrl K</kbd>
              </button>
              <SearchPanel
                open={search}
                close={() => setSearch(false)}
                containerRef={searchContainer}
              />
            </div>
            <div className="site-actions">
              <button
                className={`icon-button site-action-optional ${notifications ? "is-active" : ""}`}
                onClick={() => {
                  if (account) setNotifications(true);
                }}
                aria-label={t("notifications.open")}
                disabled={!account}
              >
                <Bell size={20} />
                {chat.unread > 0 && <span className="unread-dot" />}
              </button>
              <button
                className="icon-button"
                onClick={chat.show}
                aria-label={
                  chat.unread
                    ? t("chat.unread", { count: chat.unread })
                    : t("chat.open")
                }
              >
                <MessageCircle size={20} />
                {chat.unread > 0 && unreadBadge && (
                  <span className="badge">
                    {chat.unread > 99 ? "99+" : chat.unread}
                  </span>
                )}
              </button>
              <span className="site-divider" />
              <button
                className="icon-button site-action-optional"
                onClick={() => setLocale(true)}
                aria-label={t("locale.title")}
              >
                <Globe2 size={20} />
              </button>
              {account ? (
                <details className="account-menu" ref={accountMenu}>
                  <summary aria-label={t("account.title")}>
                    <Avatar name={account.username} />
                    <ChevronDown size={14} />
                  </summary>
                  <div className="menu-panel">
                    <div className="menu-identity">
                      <strong>{account.username}</strong>
                      <small>
                        {account.isAdmin ? t("admin.admin") : t("admin.member")}
                      </small>
                    </div>
                    <Link
                      to="/settings"
                      onClick={(event) =>
                        event.currentTarget
                          .closest("details")
                          ?.removeAttribute("open")
                      }
                    >
                      <Settings size={17} />
                      {t("account.title")}
                    </Link>
                    <Link
                      to={`/players/${account.id}`}
                      onClick={(event) =>
                        event.currentTarget
                          .closest("details")
                          ?.removeAttribute("open")
                      }
                    >
                      <UserRound size={17} />
                      {t("account.publicProfile")}
                    </Link>
                    {account.isAdmin && (
                      <Link
                        to="/admin"
                        onClick={(event) =>
                          event.currentTarget
                            .closest("details")
                            ?.removeAttribute("open")
                        }
                      >
                        <Shield size={17} />
                        {t("admin.title")}
                      </Link>
                    )}
                    <button
                      onClick={() => void action.run(logout)}
                      disabled={action.busy}
                    >
                      <LogOut size={17} />
                      {t("auth.logout")}
                    </button>
                    <Alert code={action.error} />
                  </div>
                </details>
              ) : (
                <Link className="site-login" to="/login">
                  <LogIn size={16} aria-hidden="true" />
                  <span>{t("auth.login")}</span>
                </Link>
              )}
            </div>
          </div>
        </header>
        <CaptainAlertStrip />
        <ModerationHost />
        <main id="main-content" className="main-content" tabIndex={-1}>
          {loading ? (
            <Loading />
          ) : (
            <Routes>
              <Route path="/privacy" element={<PrivacyContactPage />} />
              <Route path="/" element={<HomePage />} />
              <Route path="/news/:id" element={<NewsArticlePage />} />
              <Route path="/tournaments" element={<TournamentsPage />} />
              <Route
                path="/teams"
                element={<TeamsPage key={account?.id ?? "guest"} />}
              />
              <Route
                path="/teams/:id"
                element={
                  <TeamPage
                    key={`${location.pathname}:${account?.id}:${account?.isAdmin}`}
                  />
                }
              />
              <Route path="/recruitment" element={<RecruitmentPage />} />
              <Route path="/rankings" element={<RankingsPage />} />
              {[...moderationRoutes, ...competitionRoutes].map((route) => (
                <Route
                  key={route.path}
                  path={route.path}
                  element={route.element}
                />
              ))}
              <Route path="/guide" element={<GuidePage />} />
              {import.meta.env.DEV && (
                <Route path="/design" element={<DesignPage />} />
              )}
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/register"
                element={<EmailRequestPage key="register" registration />}
              />
              <Route
                path="/forgot-password"
                element={<EmailRequestPage key="recovery" />}
              />
              <Route
                path="/activate"
                element={
                  <EmailLinkPage
                    key={location.pathname + location.hash}
                    kind="activation"
                  />
                }
              />
              <Route
                path="/reset-password"
                element={
                  <EmailLinkPage
                    key={location.pathname + location.hash}
                    kind="recovery"
                  />
                }
              />
              <Route
                path="/confirm-email"
                element={
                  <EmailLinkPage
                    key={location.pathname + location.hash}
                    kind="confirmation"
                  />
                }
              />
              {["/settings", "/account"].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <RequireAccount>
                      <AccountPage />
                    </RequireAccount>
                  }
                />
              ))}
              <Route
                path="/profile"
                element={
                  <RequireAccount>
                    <Navigate to={`/players/${account?.id ?? ""}`} replace />
                  </RequireAccount>
                }
              />
              <Route
                path="/players/:id"
                element={
                  <ProfilePage
                    key={`${location.pathname}:${account?.id}:${account?.isAdmin}`}
                  />
                }
              />
              <Route
                path="/admin"
                element={
                  <RequireAccount admin>
                    <AdminPage />
                  </RequireAccount>
                }
              />
              <Route
                path="*"
                element={
                  <div className="empty-state">
                    <CircleHelp size={32} />
                    <h1>{t("error.not_found")}</h1>
                    <Link to="/" className="button">
                      {t("nav.home")}
                    </Link>
                  </div>
                }
              />
            </Routes>
          )}
        </main>
        <FlashHost />
        <PreviewSwitcher />
        <footer className="app-footer">
          <div className="footer-identity">
            <Link to="/" className="footer-brand" aria-label={t("nav.home")}>
              <BrandLogo variant="mark" />
              {t("app.title")}
            </Link>
            <span>{t("app.tagline")}</span>
          </div>
          <nav aria-label={t("footer.navigation")} className="footer-links">
            <Link to="/tournaments">{t("nav.tournaments")}</Link>
            <Link to="/teams">{t("nav.teams")}</Link>
            <Link to="/recruitment">{t("nav.recruitment")}</Link>
            <Link to="/rankings">{t("nav.rankings")}</Link>
            <Link to="/guide">{t("nav.guide")}</Link>
            <Link to="/privacy">{t("privacy.policy")}</Link>
            <Link to="/privacy#requests">{t("privacy.contact")}</Link>
            <button onClick={() => setSearch(true)}>{t("search.label")}</button>
            <button onClick={() => setLocale(true)}>{t("locale.title")}</button>
          </nav>
          <small>
            {t("footer.copyright", { year: String(new Date().getFullYear()) })}
          </small>
        </footer>
      </div>
      {navigation && (
        <Dialog
          title={t("nav.main")}
          close={() => setNavigation(false)}
          className="navigation-dialog"
        >
          <Navigation close={() => setNavigation(false)} />
          <div className="menu-utilities">
            <button
              disabled={!account}
              onClick={() => {
                setNavigation(false);
                setNotifications(true);
              }}
            >
              <Bell size={18} />
              {t("notifications.open")}
            </button>
            <button
              onClick={() => {
                setNavigation(false);
                setLocale(true);
              }}
            >
              <Globe2 size={18} />
              {t("locale.title")}
            </button>
          </div>
        </Dialog>
      )}
      {locale && (
        <Dialog
          title={t("locale.title")}
          close={() => setLocale(false)}
          className="locale-dialog"
        >
          <LocaleSettings />
          <button
            className="button dialog-done"
            onClick={() => setLocale(false)}
          >
            <Check size={16} />
            {t("common.close")}
          </button>
        </Dialog>
      )}
      {notifications && (
        <Dialog
          title={t("notifications.title")}
          close={() => setNotifications(false)}
          className="notification-dialog"
        >
          <UnreadConversations
            key={`${chat.privacyRevision}:${chat.unread}:${chat.conversations[0]?.lastMessage?.id ?? 0}`}
            select={(id) => {
              setNotifications(false);
              chat.select(id);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
