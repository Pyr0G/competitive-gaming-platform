import { useState } from "react";
import { Link } from "react-router-dom";
import { Crown, Shield } from "lucide-react";
import { useSession } from "../../app/contexts";
import { TeamCrest } from "../../components/art/TeamCrest";
import { PageBanner } from "../../components/esports/PageBanner";
import { Alert, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json } from "../../lib/api";
import { useVisibleShowcaseTeams } from "../preview/store";
import {
  gameLabels,
  showcaseTournaments,
  useFormat,
  winRate,
  type ShowcaseTeam,
} from "../showcase";

type RankingView = "global" | "tournament";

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
  const { account, localDev, request } = useSession();
  const seed = useAction();
  const format = useFormat();
  const visible = useVisibleShowcaseTeams();
  const [view, setView] = useState<RankingView>("global");
  const [tournamentId, setTournamentId] = useState(
    showcaseTournaments[0]?.id ?? "",
  );
  const tournament = showcaseTournaments.find(
    (item) => item.id === tournamentId,
  );
  const scoped =
    view === "global"
      ? visible
      : visible.filter((team) => tournament?.participants.includes(team.id));
  const rows = [...scoped].sort((a, b) => b.rating - a.rating);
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
          { label: t("rankings.statTeams"), value: String(visible.length) },
          {
            label: t("rankings.statMatches"),
            value: String(
              Math.round(
                visible.reduce((sum, team) => sum + team.won + team.lost, 0) /
                  2,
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
        <button
          className={view === "global" ? "active" : ""}
          aria-pressed={view === "global"}
          onClick={() => setView("global")}
        >
          {t("rankings.global")}
        </button>
        <button
          className={view === "tournament" ? "active" : ""}
          aria-pressed={view === "tournament"}
          onClick={() => setView("tournament")}
        >
          {t("rankings.tournament")}
        </button>
      </div>
      {view === "tournament" && (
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
      {view === "tournament" && (
        <p className="muted">{t("rankings.tournamentHelp")}</p>
      )}
      {rows.length >= 3 && <Podium teams={rows} />}
      {rows.length > 0 ? (
        <section className="panel rankings-panel">
          <div className="table-scroll">
            <table className="rank-table">
              <thead>
                <tr>
                  <th>{t("rankings.place")}</th>
                  <th>{t("rankings.team")}</th>
                  <th>{t("rankings.points")}</th>
                  <th>{t("rankings.won")}</th>
                  <th>{t("rankings.lost")}</th>
                  <th>%</th>
                  <th>{t("rankings.diff")}</th>
                  <th>{t("rankings.form")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((team, index) => (
                  <tr key={team.id} className={index < 3 ? "is-top" : ""}>
                    <td>
                      <span className={`rank-place place-${index + 1}`}>
                        {index + 1}
                      </span>
                    </td>
                    <td>
                      <Link to={`/teams/${team.id}`} className="rank-team">
                        <TeamCrest name={team.name} tag={team.tag} size={32} />
                        <strong>{team.name}</strong>
                        <small className="game-chip">
                          {gameLabels[team.game]}
                        </small>
                      </Link>
                    </td>
                    <td>
                      <b>{team.rating}</b>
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
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="panel">
          <p className="muted">{t("rankings.emptyTournament")}</p>
        </section>
      )}
    </div>
  );
}
