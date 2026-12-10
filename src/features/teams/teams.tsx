import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search, Users, X } from "lucide-react";
import {
  maxSearchLength,
  minSearchLength,
  normalizeSearchQuery,
  type TeamSummary,
  type TeamsResponse,
} from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { PageBanner } from "../../components/esports/PageBanner";
import { Alert, Loading, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";
import { clearTeamDraft, readTeamDraft } from "../../lib/drafts";
import { teamGamesStore } from "../funnel/drafts";
import { useModerationMap } from "../preview/store";
import { gameLabels, showcaseTeams, type Game } from "../showcase";
import { CreateTeamDialog } from "./CreateTeamDialog";
import { TeamCard } from "./TeamCard";
import { TeamIcon } from "./team-icon";

export { TeamPage } from "./TeamProfile";

function teamListPath(query: string, cursor?: string): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `/teams?${search}` : "/teams";
}

function RealTeamCard({ team }: { team: TeamSummary }) {
  const { t, date } = useLocale();
  const games = teamGamesStore.use();
  const game = games[team.id];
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
            {game ? ` · ${gameLabels[game]}` : ""}
          </small>
        </div>
      </div>
      <div className="team-card-foot">
        <span className="roster-pips" aria-hidden="true">
          {Array.from({ length: Math.min(team.memberCount, 5) }, (_, index) => (
            <i key={index} />
          ))}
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
  const { t } = useLocale();
  const { request, account } = useSession();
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
  const moderation = useModerationMap();
  const term = normalizeSearchQuery(query);
  const shortQuery = term.length > 0 && [...term].length < minSearchLength;
  function changeQuery(value: string) {
    queryEpoch.current++;
    const next = normalizeSearchQuery(value);
    setQuery(value);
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
        request<TeamsResponse>(teamListPath(query.trim()), {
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
  }, [query, request, account]);
  function loadMore() {
    if (!cursor) return;
    const currentEpoch = queryEpoch.current;
    void more.run(async () => {
      try {
        const result = await request<TeamsResponse>(
          teamListPath(query.trim(), cursor),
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
  const visibleDemo = showcaseTeams.filter(
    (team) => !moderation[team.id]?.deleted,
  );
  const demo = visibleDemo.filter(
    (team) =>
      (game === "all" || team.game === game) &&
      (!recruiting || team.recruiting) &&
      (!needle ||
        team.name.toLowerCase().includes(needle) ||
        team.tag.toLowerCase().includes(needle)),
  );
  const total = teams.length + visibleDemo.length;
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
          { label: t("teams.statTeams"), value: String(total) },
          {
            label: t("teams.statRecruiting"),
            value: String(visibleDemo.filter((item) => item.recruiting).length),
          },
          { label: t("teams.statGames"), value: "2" },
        ]}
        actions={
          <div className="section-toolbar">
            {account?.isAdmin && (
              <Link to="/admin" className="button button-secondary">
                {t("admin.openPanel")}
              </Link>
            )}
            <button className="button" onClick={() => setCreateOpen(true)}>
              <Plus size={17} />
              {t("teams.create")}
            </button>
          </div>
        }
      />
      <div className="filter-strip">
        <div className="input-with-icon team-search">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => changeQuery(event.target.value)}
            maxLength={maxSearchLength}
            placeholder={t("teams.search")}
            aria-label={t("teams.search")}
          />
          {query && (
            <button
              className="icon-button"
              onClick={() => changeQuery("")}
              aria-label={t("search.clear")}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="chip-group" role="group" aria-label={t("funnel.game")}>
          {(["all", "cs2", "valorant"] as const).map((item) => (
            <button
              key={item}
              className={`chip${game === item ? " is-active" : ""}`}
              aria-pressed={game === item}
              onClick={() => setGame(item)}
            >
              {item === "all" ? t("filters.all") : gameLabels[item]}
            </button>
          ))}
        </div>
        <button
          className={`chip${recruiting ? " is-active" : ""}`}
          aria-pressed={recruiting}
          onClick={() => setRecruiting((value) => !value)}
        >
          {t("teams.recruiting")}
        </button>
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
      ) : !term ? (
        <div className="empty-state compact">
          <Users size={28} />
          <h3>{t("teams.empty")}</h3>
          <p>{t("teams.emptyHelp")}</p>
        </div>
      ) : null}
      {shortQuery ? (
        <p className="muted">{t("search.minimum")}</p>
      ) : (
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
            <p className="muted">{t("teams.noMatches")}</p>
          )}
        </section>
      )}
      {createOpen && <CreateTeamDialog close={closeCreate} />}
    </div>
  );
}
