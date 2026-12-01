import { useState } from "react";
import { Link } from "react-router-dom";
import { ChartNoAxesColumnIncreasing, Shield } from "lucide-react";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import { PageHeading } from "../../components/ui";

type RankingView = "global" | "tournament";

const demoRows = [
  { place: 1, team: "Neon Vanguard", played: 8, won: 7, lost: 1, diff: "+42" },
  { place: 2, team: "Northline", played: 8, won: 6, lost: 2, diff: "+21" },
  { place: 3, team: "Red Circuit", played: 8, won: 5, lost: 3, diff: "+9" },
  { place: 4, team: "Ashline", played: 8, won: 4, lost: 4, diff: "-3" },
  { place: 5, team: "Pulse Nine", played: 8, won: 2, lost: 6, diff: "-28" },
] as const;

export function RankingsPage() {
  const { t } = useLocale();
  const { account } = useSession();
  const [view, setView] = useState<RankingView>("global");
  const [tournament, setTournament] = useState("");
  const showDemo = Boolean(account?.isAdmin);
  return (
    <div className="page-container section-page">
      <PageHeading eyebrow="nav.rankings" title="rankings.title" />
      <div className="section-toolbar">
        <p className="section-description">{t("rankings.help")}</p>
        {account?.isAdmin && (
          <Link to="/admin" className="button button-secondary">
            <Shield size={16} />
            {t("admin.openPanel")}
          </Link>
        )}
      </div>
      <div className="tabs">
        <button
          className={view === "global" ? "active" : ""}
          onClick={() => setView("global")}
        >
          {t("rankings.global")}
        </button>
        <button
          className={view === "tournament" ? "active" : ""}
          onClick={() => setView("tournament")}
        >
          {t("rankings.tournament")}
        </button>
      </div>
      <section className="panel rankings-panel">
        {showDemo ? (
          <>
            <div className="demo-banner">
              <div>
                <strong>{t("rankings.demoBadge")}</strong>
                <p className="muted">{t("admin.demoSeedHelp")}</p>
              </div>
              <Link
                to="/admin"
                className="button button-secondary button-small"
              >
                {t("admin.demoSeed")}
              </Link>
            </div>
            {view === "tournament" && (
              <label className="inline-label rankings-select">
                {t("rankings.pickTournament")}
                <select
                  value={tournament}
                  onChange={(event) => setTournament(event.target.value)}
                >
                  <option value="">{t("rankings.noTournaments")}</option>
                  <option value="demo-cup">Demo Winter Cup</option>
                </select>
              </label>
            )}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("rankings.place")}</th>
                    <th>{t("rankings.team")}</th>
                    <th>{t("rankings.played")}</th>
                    <th>{t("rankings.won")}</th>
                    <th>{t("rankings.lost")}</th>
                    <th>{t("rankings.diff")}</th>
                  </tr>
                </thead>
                <tbody>
                  {view === "tournament" && !tournament ? (
                    <tr>
                      <td colSpan={6}>
                        <div className="empty-state compact">
                          <ChartNoAxesColumnIncreasing size={28} />
                          <h3>{t("rankings.emptyTournament")}</h3>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    demoRows.map((row) => (
                      <tr className="ranking-demo" key={row.place}>
                        <td>
                          <span className="rank-place">{row.place}</span>
                        </td>
                        <td>
                          <strong>{row.team}</strong>
                        </td>
                        <td>{row.played}</td>
                        <td>{row.won}</td>
                        <td>{row.lost}</td>
                        <td>{row.diff}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="empty-state compact">
            <ChartNoAxesColumnIncreasing size={28} />
            <h3>
              {t(
                account
                  ? "rankings.emptyGlobal"
                  : "rankings.loginRequired",
              )}
            </h3>
            <p>
              {t(account ? "rankings.emptyHelp" : "rankings.loginRequiredHelp")}
            </p>
            <Link to="/guide" className="button button-secondary">
              {t("rankings.seeGuide")}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
