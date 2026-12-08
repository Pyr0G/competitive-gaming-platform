import { Link } from "react-router-dom";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import { useModeration } from "../preview/store";
import { gameLabels, winRate, type ShowcaseTeam } from "../showcase";

export function TeamCard({ team }: { team: ShowcaseTeam }) {
  const { t } = useLocale();
  const moderation = useModeration(team.id);
  const name = moderation.name ?? team.name;
  const tag = moderation.tag ?? team.tag;
  return (
    <Link to={`/teams/${team.id}`} className="team-card cgp-lift">
      <div className="team-card-head">
        <TeamCrest name={name} tag={tag} size={64} />
        <div>
          <strong>{name}</strong>
          <small>
            <img
              src={`/flags/${team.country}.svg`}
              alt=""
              width={16}
              height={12}
            />
            [{tag}] · {gameLabels[team.game]}
          </small>
        </div>
      </div>
      {moderation.status !== "active" && (
        <div className="team-card-status">
          <StatusBadge
            status={moderation.status === "review" ? "review" : "closed"}
          />
        </div>
      )}
      <div className="team-card-stats">
        <div>
          <b>
            {team.won}-{team.lost}
          </b>
          <small>{t("teams.record")}</small>
        </div>
        <div>
          <b>{winRate(team)}%</b>
          <small>{t("teams.winRate")}</small>
        </div>
        <div>
          <b>{team.rating}</b>
          <small>{t("teams.rating")}</small>
        </div>
      </div>
      <div className="team-card-foot">
        <span className="roster-pips" aria-label={t("teams.rosterFull")}>
          {team.roster.map((player) => (
            <i key={player.handle} title={player.handle} />
          ))}
        </span>
        <span className="form-pips" aria-hidden="true">
          {team.form.map((result, index) => (
            <i key={index} className={result === "W" ? "is-win" : "is-loss"}>
              {result}
            </i>
          ))}
        </span>
        {team.recruiting && (
          <span className="recruiting-chip">{t("teams.recruiting")}</span>
        )}
      </div>
    </Link>
  );
}
