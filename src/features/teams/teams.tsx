import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Plus, Search, Ticket, Users, X } from "lucide-react";
import {
  maxSearchLength,
  minSearchLength,
  normalizeSearchQuery,
  teamGames,
  type TeamSummary,
  type TeamsResponse,
} from "../../../shared/contracts";
import { starterLimit, substituteLimit } from "../../../shared/roster";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { PageBanner } from "../../components/esports/PageBanner";
import { Alert, Loading, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";
import {
  clearInvitation,
  clearTeamDraft,
  readInvitation,
  readTeamDraft,
} from "../../lib/drafts";
import { useVisibleShowcaseTeams } from "../preview/store";
import { gameLabels, type Game } from "../showcase";
import { CreateTeamDialog } from "./CreateTeamDialog";
import { TeamCard } from "./TeamCard";
import { TeamHandoverInbox } from "./TeamHandover";
import { JoinTeamDialog } from "./TeamInvitations";
import { TeamIcon } from "./team-icon";

export { TeamPage } from "./TeamProfile";

function teamListPath(
  query: string,
  game: Game | "all",
  recruiting: boolean,
  cursor?: string,
): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (game !== "all") params.set("game", game);
  if (recruiting) params.set("recruiting", "true");
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `/teams?${search}` : "/teams";
}

function RealTeamCard({ team }: { team: TeamSummary }) {
  const { t, date } = useLocale();
  return (
    <Link to={`/teams/${team.id}`} className="team-card cgp-lift">
      <div className="team-card-head">
        {team.iconPixels ? (
          <TeamIcon pixels={team.iconPixels} />
        ) : (
          <TeamCrest name={team.name} tag={team.tag} size={64} />
        )}
        <div>
          <strong>
            {team.name}
            {team.status !== "approved" &&
              ` · ${t(team.status === "pending" ? "teams.pending" : "teams.rejected")}`}
          </strong>
          <small>
            <span>{team.tag}</span>
            {team.game ? ` · ${gameLabels[team.game]}` : ""}
          </small>
          {team.moderationStatus !== "active" && (
            <span className={`mod-pill is-${team.moderationStatus}`}>
              {t(`mod.status.${team.moderationStatus}`)}
            </span>
          )}
        </div>
      </div>
      {team.recruiting && (
        <div className="roster-openings">
          <span className="recruiting-chip">{t("teams.recruiting")}</span>
          <small>
            {t("roster.openings", {
              starters: team.starterPlaces,
              substitutes: team.substitutePlaces,
            })}
          </small>
        </div>
      )}
      <div className="team-card-foot">
        <span className="roster-pips" aria-hidden="true">
          {Array.from(
            {
              length: Math.min(
                team.memberCount,
                starterLimit + substituteLimit,
              ),
            },
            (_, index) => (
              <i key={index} />
            ),
          )}
        </span>
        <small className="muted">
          {team.captainUsername === null
            ? t("teams.captainUnavailable")
            : t("teams.captain", { name: team.captainUsername })}
          {" · "}
          {t("teams.members", { count: team.memberCount })} ·{" "}
          {date(team.createdAt)}
        </small>
      </div>
    </Link>
  );
}

export function TeamsPage() {
  const { t, number } = useLocale();
  const { request, account } = useSession();
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const linkedCode = hash.startsWith("#invite=") ? hash.slice(8, 72) : null;
  const [invitation, setJoinCode] = useState(
    () => linkedCode ?? readInvitation(account?.id),
  );
  if (linkedCode !== null && linkedCode !== invitation) setJoinCode(linkedCode);
  useEffect(() => {
    if (!account) clearInvitation();
  }, [account]);
  useEffect(() => {
    if (linkedCode !== null) navigate({ pathname, search }, { replace: true });
  }, [linkedCode, navigate, pathname, search]);
  function closeJoin() {
    clearInvitation(account?.id);
    setJoinCode(null);
  }
  const [query, setQuery] = useState("");
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(() =>
    Boolean(account && readTeamDraft(account.id)),
  );
  const [game, setGame] = useState<Game | "all">("all");
  const [recruiting, setRecruiting] = useState(false);
  const queryEpoch = useRef(0);
  const more = useAction();
  const visibleDemo = useVisibleShowcaseTeams();
  const term = normalizeSearchQuery(query);
  const shortQuery = term.length > 0 && [...term].length < minSearchLength;
  function changeFilters(
    value: string,
    nextGame: Game | "all",
    open = recruiting,
  ) {
    if (value === query && nextGame === game && open === recruiting) return;
    queryEpoch.current++;
    const next = normalizeSearchQuery(value);
    setQuery(value);
    setGame(nextGame);
    setRecruiting(open);
    setTeams([]);
    setCursor(null);
    setError("");
    more.setError("");
    setLoading(!next || [...next].length >= minSearchLength);
  }
  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    const currentEpoch = queryEpoch.current;
    const isCurrent = () =>
      !controller.signal.aborted && currentEpoch === queryEpoch.current;
    const search = normalizeSearchQuery(query);
    if (search && [...search].length < minSearchLength)
      return () => controller.abort();
    const timer = setTimeout(
      () => {
        request<TeamsResponse>(teamListPath(query.trim(), game, recruiting), {
          signal: controller.signal,
        })
          .then((result) => {
            if (!isCurrent()) return;
            setTeams(result.teams);
            setCursor(result.nextCursor);
          })
          .catch((failure) => {
            if (isCurrent())
              setError(
                failure instanceof RequestError ? failure.code : "generic",
              );
          })
          .finally(() => {
            if (isCurrent()) setLoading(false);
          });
      },
      search ? 250 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, game, recruiting, request, account]);
  function loadMore() {
    if (!cursor) return;
    const currentEpoch = queryEpoch.current;
    void more.run(async () => {
      try {
        const result = await request<TeamsResponse>(
          teamListPath(query.trim(), game, recruiting, cursor),
        );
        if (currentEpoch !== queryEpoch.current) return;
        setTeams((current) => [...current, ...result.teams]);
        setCursor(result.nextCursor);
      } catch (failure) {
        if (currentEpoch === queryEpoch.current) throw failure;
      }
    });
  }
  function closeCreate() {
    clearTeamDraft(account?.id);
    setCreateOpen(false);
  }
  const needle = query.trim().toLowerCase();
  const demo = visibleDemo.filter(
    (team) =>
      (game === "all" || team.game === game) &&
      (!recruiting || team.recruiting) &&
      (!needle ||
        team.name.toLowerCase().includes(needle) ||
        team.tag.toLowerCase().includes(needle)),
  );
  const shown = [...teams, ...demo];
  const noMatches = (
    <p className="muted" role="status">
      {t("teams.noMatches")}
    </p>
  );
  return (
    <div className="page-container section-page teams-page">
      <PageBanner
        eyebrow={t("nav.teams")}
        title={t("teams.title")}
        description={t("teams.help")}
        icon="teams"
        tone="cyan"
        backdrop="hex"
        stats={[
          { label: t("roster.shown"), value: number(shown.length) },
          {
            label: t("teams.statRecruiting"),
            value: number(shown.filter((item) => item.recruiting).length),
          },
          { label: t("teams.statGames"), value: number(teamGames.length) },
        ]}
        actions={
          <div className="section-toolbar">
            {account?.isAdmin && (
              <Link to="/admin" className="button button-secondary">
                {t("admin.openPanel")}
              </Link>
            )}
            <button
              className="button button-secondary"
              onClick={() => setJoinCode("")}
            >
              <Ticket size={17} aria-hidden="true" />
              {t("roster.join")}
            </button>
            <button className="button" onClick={() => setCreateOpen(true)}>
              <Plus size={17} />
              {t("teams.create")}
            </button>
          </div>
        }
      />
      {account && <TeamHandoverInbox key={account.id} />}
      <div className="filter-strip">
        <div className="input-with-icon team-search">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => changeFilters(event.target.value, game)}
            maxLength={maxSearchLength}
            placeholder={t("teams.search")}
            aria-label={t("teams.search")}
          />
          {query && (
            <button
              className="icon-button"
              onClick={() => changeFilters("", game)}
              aria-label={t("search.clear")}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="chip-group" role="group" aria-label={t("funnel.game")}>
          {(["all", ...teamGames] as const).map((item) => (
            <button
              key={item}
              className={`chip${game === item ? " is-active" : ""}`}
              aria-pressed={game === item}
              onClick={() => changeFilters(query, item)}
            >
              {item === "all" ? t("filters.all") : gameLabels[item]}
            </button>
          ))}
        </div>
        {(account || visibleDemo.length > 0) && (
          <button
            className={`chip${recruiting ? " is-active" : ""}`}
            aria-pressed={recruiting}
            onClick={() => changeFilters(query, game, !recruiting)}
          >
            {t("teams.recruiting")}
          </button>
        )}
      </div>
      {!account ? (
        <div className="empty-state compact">
          <Users size={28} />
          <h2>{t("teams.loginRequired")}</h2>
          <p>{t("teams.loginRequiredHelp")}</p>
          <Link to="/login?next=/teams" className="button">
            {t("auth.login")}
          </Link>
        </div>
      ) : shortQuery ? null : loading ? (
        <Loading />
      ) : error ? (
        <Alert code={error} />
      ) : teams.length > 0 ? (
        <section className="home-block">
          <h2 className="section-title">{t("teams.registered")}</h2>
          <div className="entity-list card-grid cgp-stagger">
            {teams.map((team) => (
              <RealTeamCard team={team} key={team.id} />
            ))}
          </div>
          {cursor && (
            <button
              className="button button-secondary load-more"
              disabled={more.busy}
              onClick={loadMore}
            >
              {t("common.more")}
            </button>
          )}
          <Alert code={more.error} />
        </section>
      ) : !term && game === "all" && !recruiting ? (
        <div className="empty-state compact">
          <Users size={28} />
          <h3>{t("teams.empty")}</h3>
          <p>{t("teams.emptyHelp")}</p>
          <button className="button" onClick={() => setCreateOpen(true)}>
            <Plus size={17} />
            {t("teams.create")}
          </button>
        </div>
      ) : visibleDemo.length === 0 ? (
        noMatches
      ) : null}
      {shortQuery ? (
        <p className="muted">{t("search.minimum")}</p>
      ) : visibleDemo.length > 0 ? (
        <section className="home-block">
          <h2 className="section-title">
            {t("teams.showcase")}
            <span className="demo-chip">{t("demo.badge")}</span>
          </h2>
          {demo.length ? (
            <div className="card-grid cgp-stagger">
              {demo.map((team) => (
                <TeamCard team={team} key={team.id} />
              ))}
            </div>
          ) : (
            noMatches
          )}
        </section>
      ) : null}
      {invitation !== null ? (
        <JoinTeamDialog
          key={invitation}
          initial={invitation}
          close={closeJoin}
        />
      ) : (
        createOpen && <CreateTeamDialog close={closeCreate} />
      )}
    </div>
  );
}
