import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Crown, MessageSquarePlus, Users } from "lucide-react";
import type { TeamDetails } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { RankBadge, type RankTier } from "../../components/art/RankBadge";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Avatar, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";
import { teamGamesStore } from "../funnel/drafts";
import { AlertBanner } from "../preview/AlertBanner";
import {
  useIsTeamCaptain,
  useModeration,
  useViewerRole,
} from "../preview/store";
import {
  findShowcaseTeam,
  findShowcaseTournament,
  gameLabels,
  showcaseMatches,
  winRate,
  useFormat,
  type Game,
} from "../showcase";
import { TeamAdminRail } from "./TeamAdminRail";

type Member = {
  key: string;
  name: string;
  role: string;
  captain: boolean;
  tier?: RankTier;
  href?: string;
};

type View = {
  id: string;
  name: string;
  tag: string;
  game?: Game;
  country?: string;
  captainId: string | null;
  members: Member[];
  record?: { won: number; lost: number; rating: number; balance: number };
  form?: ("W" | "L")[];
  recruiting?: boolean;
  subtitle: string;
};

function Profile({ view }: { view: View }) {
  const { t } = useLocale();
  const format = useFormat();
  const role = useViewerRole();
  const moderation = useModeration(view.id);
  const captain = useIsTeamCaptain(view.id, view.captainId);
  const name = moderation.name ?? view.name;
  const tag = moderation.tag ?? view.tag;
  const open = moderation.alerts.filter((alert) => !alert.acknowledged);
  const matches = showcaseMatches.filter(
    (match) => match.teamA === view.id || match.teamB === view.id,
  );
  return (
    <div className="page-container section-page team-profile">
      {role === "admin" && (
        <TeamAdminRail teamId={view.id} name={view.name} tag={view.tag} />
      )}
      {captain &&
        open.map((alert) => (
          <AlertBanner
            key={alert.id}
            teamId={view.id}
            alert={alert}
            teamName={name}
          />
        ))}
      <header className="team-hero">
        <ArtBackdrop variant="tactical" tone="red" />
        <TeamCrest name={name} tag={tag} size={132} />
        <div className="team-hero-copy">
          <div className="team-hero-badges">
            {moderation.status === "review" && <StatusBadge status="review" />}
            {moderation.status === "suspended" && (
              <StatusBadge status="closed" />
            )}
            {view.game && (
              <span className="game-chip">{gameLabels[view.game]}</span>
            )}
            {view.recruiting && (
              <span className="recruiting-chip">{t("teams.recruiting")}</span>
            )}
          </div>
          <h1>{name}</h1>
          <p className="muted">
            {view.country && (
              <img
                src={`/flags/${view.country}.svg`}
                alt=""
                width={18}
                height={13}
              />
            )}
            [{tag}] · {view.subtitle}
          </p>
          {moderation.status === "review" && (
            <p className="team-notice">{t("team.reviewNotice")}</p>
          )}
          {moderation.status === "suspended" && (
            <p className="team-notice is-danger">{t("team.suspendedNotice")}</p>
          )}
        </div>
        {view.recruiting && (
          <Link to="/recruitment" className="button team-hero-action">
            <MessageSquarePlus size={17} />
            {t("team.apply")}
          </Link>
        )}
      </header>
      {view.record && (
        <dl className="team-stats">
          <div>
            <dd>
              {view.record.won}-{view.record.lost}
            </dd>
            <dt>{t("teams.record")}</dt>
          </div>
          <div>
            <dd>{winRate(view.record)}%</dd>
            <dt>{t("teams.winRate")}</dt>
          </div>
          <div>
            <dd>{view.record.rating}</dd>
            <dt>{t("teams.rating")}</dt>
          </div>
          <div>
            <dd>{format.signed(view.record.balance)}</dd>
            <dt>{t("rankings.roundBalance")}</dt>
          </div>
          <div>
            <dd className="form-pips">
              {(view.form ?? []).map((result, index) => (
                <i
                  key={index}
                  className={result === "W" ? "is-win" : "is-loss"}
                >
                  {result}
                </i>
              ))}
            </dd>
            <dt>{t("rankings.form")}</dt>
          </div>
        </dl>
      )}
      <section className="home-block">
        <h2 className="section-title">
          {t("teams.roster")}
          <span className="roster-count">{view.members.length}/5</span>
        </h2>
        {view.members.length > 0 ? (
          <div className="roster-grid cgp-stagger">
            {view.members.map((member) => {
              const body = (
                <>
                  {member.tier ? (
                    <RankBadge tier={member.tier} size={44} />
                  ) : (
                    <Avatar name={member.name} />
                  )}
                  <div>
                    <strong>
                      {member.captain && (
                        <Crown size={14} aria-label={t("teams.roleCaptain")} />
                      )}
                      {member.name}
                    </strong>
                    <small>{member.role}</small>
                  </div>
                </>
              );
              return member.href ? (
                <Link
                  to={member.href}
                  className="roster-card cgp-lift"
                  key={member.key}
                >
                  {body}
                </Link>
              ) : (
                <div className="roster-card" key={member.key}>
                  {body}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted">{t("teams.rosterEmpty")}</p>
        )}
      </section>
      {matches.length > 0 && (
        <section className="home-block">
          <h2 className="section-title">{t("team.matches")}</h2>
          <div className="match-list">
            {matches.map((match) => {
              const other = findShowcaseTeam(
                match.teamA === view.id ? match.teamB : match.teamA,
              );
              const mine = match.teamA === view.id;
              const scored = mine ? match.scoreA : match.scoreB;
              const against = mine ? match.scoreB : match.scoreA;
              const tournament = findShowcaseTournament(match.tournamentId);
              return (
                <div className="match-row" key={match.id}>
                  <StatusBadge
                    status={
                      match.status === "live"
                        ? "live"
                        : match.status === "finished"
                          ? "finished"
                          : "upcoming"
                    }
                  />
                  <span>{tournament?.name}</span>
                  <b>
                    {match.status === "upcoming"
                      ? t("ticker.versus")
                      : `${scored} : ${against}`}
                  </b>
                  <span className="match-opponent">
                    {other && (
                      <>
                        <TeamCrest
                          name={other.name}
                          tag={other.tag}
                          size={22}
                        />
                        {other.name}
                      </>
                    )}
                  </span>
                  <small>{match.map}</small>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {role === "admin" && moderation.alerts.length > 0 && (
        <section className="home-block">
          <h2 className="section-title">{t("admin.rail.sentAlerts")}</h2>
          <p className="muted">{t("admin.rail.captainView")}</p>
          {moderation.alerts.map((alert) => (
            <AlertBanner
              key={alert.id}
              teamId={view.id}
              alert={alert}
              teamName={name}
              interactive={false}
            />
          ))}
        </section>
      )}
    </div>
  );
}

export function TeamPage() {
  const { id = "" } = useParams();
  const { t, date } = useLocale();
  const { request } = useSession();
  const games = teamGamesStore.use();
  const [team, setTeam] = useState<TeamDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const showcase = findShowcaseTeam(id);
  useEffect(() => {
    if (showcase) return;
    const controller = new AbortController();
    request<{ team: TeamDetails }>(`/teams/${encodeURIComponent(id)}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setTeam(result.team);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, request, showcase]);
  if (showcase) {
    return (
      <Profile
        view={{
          id: showcase.id,
          name: showcase.name,
          tag: showcase.tag,
          game: showcase.game,
          country: showcase.country,
          captainId: null,
          recruiting: showcase.recruiting,
          record: {
            won: showcase.won,
            lost: showcase.lost,
            rating: showcase.rating,
            balance: showcase.roundBalance,
          },
          form: showcase.form,
          subtitle: t("teams.created", { date: date(showcase.founded) }),
          members: showcase.roster.map((player) => ({
            key: player.handle,
            name: player.handle,
            role: player.role,
            captain: player.captain,
            tier: player.tier,
          })),
        }}
      />
    );
  }
  if (loading) return <Loading />;
  if (!team)
    return (
      <div className="empty-state">
        <Users size={32} />
        <h1>{t("teams.notFound")}</h1>
        <Alert code={error} />
        <Link to="/teams" className="button button-secondary">
          {t("nav.teams")}
        </Link>
      </div>
    );
  return (
    <Profile
      view={{
        id: team.id,
        name: team.name,
        tag: team.tag,
        game: games[team.id],
        captainId: team.captainId,
        subtitle: `${
          team.captainUsername === null
            ? t("teams.captainUnavailable")
            : t("teams.captain", { name: team.captainUsername })
        } · ${t("teams.created", { date: date(team.createdAt) })}`,
        members: team.members.map((member) => ({
          key: member.id,
          name: member.username,
          role: t(
            member.role === "captain"
              ? "teams.roleCaptain"
              : "teams.roleMember",
          ),
          captain: member.role === "captain",
          href: `/players/${member.id}`,
        })),
      }}
    />
  );
}
