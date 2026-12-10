import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, Crown, Minus, Search, Shield } from "lucide-react";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { PageBanner } from "../../components/esports/PageBanner";
import { Alert, useAction } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { json } from "../../lib/api";
import { movement, ratingSeries, sparklinePath } from "../competition/trend";
import { EmptyState } from "../../components/EmptyState";
import {
  useShowcaseTournaments,
  useVisibleShowcaseTeams,
} from "../preview/store";
import {
  gameLabels,
  useFormat,
  winRate,
  type Game,
  type ShowcaseTeam,
} from "../showcase";

type Scope = "global" | "tournament";
type SortKey = "rating" | "winRate" | "balance" | "wins";

const sorters: Record<SortKey, (team: ShowcaseTeam) => number> = {
  rating: (team) => team.rating,
  winRate: (team) => winRate(team),
  balance: (team) => team.roundBalance,
  wins: (team) => team.won,
};

const sortKeys: { value: SortKey; key: MessageKey }[] = [
  { value: "rating", key: "rankings.points" },
  { value: "winRate", key: "teams.winRate" },
  { value: "balance", key: "rankings.roundBalance" },
  { value: "wins", key: "rankings.won" },
];

function FormPips({ form }: { form: ShowcaseTeam["form"] }) {
  return (
    <span className="form-pips">
      {form.map((result, index) => (
        <i key={index} className={result === "W" ? "is-win" : "is-loss"}>
          {result}
        </i>
      ))}
    </span>
  );
}

function Trend({ team }: { team: ShowcaseTeam }) {
  const values = ratingSeries(team.id, team.rating);
  const rising = values[values.length - 1] >= values[0];
  return (
    <svg
      className={`sparkline ${rising ? "is-up" : "is-down"}`}
      width="84"
      height="26"
      viewBox="0 0 84 26"
      aria-hidden="true"
    >
      <path d={sparklinePath(values, 84, 22)} transform="translate(0 2)" />
    </svg>
  );
}

function Movement({ teamId }: { teamId: string }) {
  const { t } = useLocale();
  const delta = movement(teamId);
  if (delta === 0)
    return (
      <span className="movement" aria-label={t("rankings.unchanged")}>
        <Minus size={14} />
      </span>
    );
  return (
    <span
      className={`movement ${delta > 0 ? "is-up" : "is-down"}`}
      aria-label={t(delta > 0 ? "rankings.up" : "rankings.down", {
        count: Math.abs(delta),
      })}
    >
      {delta > 0 ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
      {Math.abs(delta)}
    </span>
  );
}

function Podium({ teams }: { teams: ShowcaseTeam[] }) {
  const { t } = useLocale();
  const format = useFormat();
  const order = [teams[1], teams[0], teams[2]];
  const places = [2, 1, 3];
  return (
    <div className="podium cgp-stagger" aria-label={t("rankings.podium")}>
      {order.map((team, index) =>
        team ? (
          <Link
            to={`/teams/${team.id}`}
            className={`podium-step place-${places[index]}`}
            key={team.id}
          >
            {places[index] === 1 && <Crown size={22} aria-hidden="true" />}
            <TeamCrest
              name={team.name}
              tag={team.tag}
              size={places[index] === 1 ? 96 : 76}
            />
            <strong>{team.name}</strong>
            <span className="podium-rating">{team.rating}</span>
            <small>
              {team.won}-{team.lost} · {format.signed(team.roundBalance)}{" "}
              {t("rankings.diff")}
            </small>
            <b className="podium-place">{places[index]}</b>
          </Link>
        ) : null,
      )}
    </div>
  );
}

export function RankingsPage() {
  const { t } = useLocale();
  const format = useFormat();
  const { account, localDev, request } = useSession();
  const seed = useAction();
  const visible = useVisibleShowcaseTeams();
  const showcaseTournaments = useShowcaseTournaments();
  const [scope, setScope] = useState<Scope>("global");
  const [tournamentId, setTournamentId] = useState(
    showcaseTournaments[0]?.id ?? "",
  );
  const [game, setGame] = useState<Game | "all">("all");
  const [sort, setSort] = useState<SortKey>("rating");
  const [query, setQuery] = useState("");
  const tournament = showcaseTournaments.find(
    (item) => item.id === tournamentId,
  );
  const needle = query.trim().toLowerCase();
  const pool = visible.filter(
    (team) =>
      (scope === "global" || tournament?.participants.includes(team.id)) &&
      (game === "all" || team.game === game),
  );
  const ranked = [...pool].sort(
    (a, b) => b.rating - a.rating || a.name.localeCompare(b.name),
  );
  const places = new Map(ranked.map((team, index) => [team.id, index + 1]));
  const rows = ranked
    .filter(
      (team) =>
        !needle ||
        team.name.toLowerCase().includes(needle) ||
        team.tag.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        sorters[sort](b) - sorters[sort](a) || a.name.localeCompare(b.name),
    );
  return (
    <div className="page-container section-page rankings-page">
      <PageBanner
        eyebrow={t("rankings.demoBadge")}
        title={t("rankings.title")}
        description={t("rankings.help")}
        icon="ranking"
        tone="gold"
        backdrop="arena"
        actions={
          account?.isAdmin && (
            <Link to="/admin" className="button button-secondary">
              <Shield size={16} aria-hidden="true" />
              {t("admin.openPanel")}
            </Link>
          )
        }
        stats={[
          { label: t("rankings.statTeams"), value: String(ranked.length) },
          {
            label: t("rankings.statMatches"),
            value: String(
              Math.round(
                ranked.reduce((sum, team) => sum + team.won + team.lost, 0) / 2,
              ),
            ),
          },
        ]}
      />
      {account?.isAdmin && localDev && (
        <>
          <div className="demo-banner">
            <p className="muted">{t("admin.demoSeedHelp")}</p>
            <button
              className="button button-secondary button-small"
              disabled={seed.busy}
              onClick={() =>
                void seed.run(async () => {
                  await request("/admin/demo-seed", json("POST"));
                }, "admin.demoSeedDone")
              }
            >
              {t(seed.busy ? "common.loading" : "admin.demoSeed")}
            </button>
          </div>
          <Alert code={seed.error} />
          <Alert code={seed.success} success />
        </>
      )}
      <div className="tabs" role="group" aria-label={t("rankings.scope")}>
        {(["global", "tournament"] as const).map((item) => (
          <button
            key={item}
            className={scope === item ? "active" : ""}
            aria-pressed={scope === item}
            onClick={() => setScope(item)}
          >
            {t(`rankings.${item}`)}
          </button>
        ))}
      </div>
      <div className="filter-strip">
        <div className="input-with-icon team-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={t("teams.search")}
            aria-label={t("teams.search")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="chip-group" role="group" aria-label={t("cmp.game")}>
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
        <label className="inline-label">
          {t("rankings.sortBy")}
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
          >
            {sortKeys.map((item) => (
              <option key={item.value} value={item.value}>
                {t(item.key)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {scope === "tournament" && (
        <label className="inline-label rankings-select">
          {t("rankings.pickTournament")}
          <select
            value={tournamentId}
            onChange={(event) => setTournamentId(event.target.value)}
          >
            {showcaseTournaments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {gameLabels[item.game]}
              </option>
            ))}
          </select>
        </label>
      )}
      {scope === "tournament" && (
        <p className="muted">{t("rankings.tournamentHelp")}</p>
      )}
      {ranked.length >= 3 && !needle && <Podium teams={ranked} />}
      {rows.length > 0 ? (
        <section className="panel rankings-panel">
          <div className="table-scroll">
            <table className="rank-table">
              <thead>
                <tr>
                  <th>{t("rankings.place")}</th>
                  <th>{t("rankings.team")}</th>
                  <th>{t("rankings.points")}</th>
                  <th>{t("rankings.trend")}</th>
                  <th>{t("rankings.won")}</th>
                  <th>{t("rankings.lost")}</th>
                  <th>%</th>
                  <th>{t("rankings.diff")}</th>
                  <th>{t("rankings.form")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((team) => {
                  const place = places.get(team.id) ?? 0;
                  return (
                    <tr key={team.id} className={place <= 3 ? "is-top" : ""}>
                      <td>
                        <span className={`rank-place place-${place}`}>
                          {place}
                        </span>
                        <Movement teamId={team.id} />
                      </td>
                      <td>
                        <Link to={`/teams/${team.id}`} className="rank-team">
                          <TeamCrest
                            name={team.name}
                            tag={team.tag}
                            size={32}
                          />
                          <strong>{team.name}</strong>
                          <small className="game-chip">
                            {gameLabels[team.game]}
                          </small>
                        </Link>
                      </td>
                      <td>
                        <b>{team.rating}</b>
                      </td>
                      <td>
                        <Trend team={team} />
                      </td>
                      <td>{team.won}</td>
                      <td>{team.lost}</td>
                      <td>{winRate(team)}%</td>
                      <td
                        className={
                          team.roundBalance >= 0 ? "is-positive" : "is-negative"
                        }
                      >
                        {format.signed(team.roundBalance)}
                      </td>
                      <td>
                        <FormPips form={team.form} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : visible.length === 0 ? (
        <EmptyState
          icon="ranking"
          tone="gold"
          title={t("empty.rankings")}
          help={t("empty.rankingsHelp")}
          actions={[
            { to: "/teams", label: t("empty.ctaTeam"), primary: true },
            { to: "/tournaments", label: t("empty.ctaTournaments") },
          ]}
        />
      ) : (
        <section className="panel">
          <p className="muted">
            {t(
              scope === "tournament" && !needle && game === "all"
                ? "rankings.emptyTournament"
                : "teams.noMatches",
            )}
          </p>
        </section>
      )}
    </div>
  );
}
