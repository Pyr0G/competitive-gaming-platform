import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Crown, MessageSquarePlus, Settings, Users } from "lucide-react";
import type { TeamDetails } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { RankBadge, type RankTier } from "../../components/art/RankBadge";
import { StatusBadge } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { Alert, Avatar, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import { RequestError } from "../../lib/api";
import { TeamHistory } from "../history/History";
import { SanctionExpiry } from "../moderation/Sanction";
import { AlertBanner } from "../preview/AlertBanner";
import {
  useIsTeamCaptain,
  useModeration,
  useShowcaseTeamLookup,
  useVisibleShowcaseMatches,
  useViewerRole,
} from "../preview/store";
import {
  findShowcaseTeam,
  findShowcaseTournament,
  gameLabels,
  winRate,
  useFormat,
  type Game,
} from "../showcase";
import { TeamAdminRail } from "./TeamAdminRail";
import { StoredTeamAdminRail } from "./StoredTeamAdminRail";
import { CreateTeamDialog } from "./CreateTeamDialog";
import { TeamHandover } from "./TeamHandover";
import { TeamRoster } from "./TeamRoster";
import { TeamIcon } from "./team-icon";
import { useDemoMode } from "../../lib/demo-mode";

type Member = {
  key: string;
  name: string;
  role: string;
  captain: boolean;
  tier?: RankTier;
};

type View = {
  id: string;
  name: string;
  tag: string;
  game: Game | null;
  country?: string;
  captainId: string | null;
  members: Member[];
  record?: { won: number; lost: number; rating: number; balance: number };
  form?: ("W" | "L")[];
  recruiting?: boolean;
  subtitle: string;
  status?: TeamDetails["status"];
  moderationStatus?: TeamDetails["moderationStatus"];
  iconPixels?: string | null;
};

function Profile({
  view,
  adminRail,
  edit,
  team,
  roster,
}: {
  view: View;
  adminRail?: ReactNode;
  edit?: () => void;
  team?: TeamDetails;
  roster?: ReactNode;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const role = useViewerRole();
  const preview = useModeration(view.id);
  const getShowcaseTeam = useShowcaseTeamLookup();
  const moderation = view.status ? undefined : preview;
  const moderationStatus = view.moderationStatus ?? moderation?.status;
  const captain = useIsTeamCaptain(view.id, view.captainId);
  const name = moderation?.name ?? view.name;
  const tag = moderation?.tag ?? view.tag;
  const open = moderation?.alerts.filter((alert) => !alert.acknowledged) ?? [];
  const matches = useVisibleShowcaseMatches().filter(
    (match) => match.teamA === view.id || match.teamB === view.id,
  );
  if (moderation?.deleted) return <TeamUnavailable />;
  return (
    <div className="page-container section-page team-profile">
      {adminRail}
      {moderation && role === "admin" && (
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
      <header className="team-hero team-header">
        <ArtBackdrop variant="tactical" tone="red" />
        {view.iconPixels ? (
          <TeamIcon pixels={view.iconPixels} />
        ) : (
          <TeamCrest name={name} tag={tag} size={132} />
        )}
        <div className="team-hero-copy">
          <div className="team-hero-badges">
            {moderationStatus === "review" && <StatusBadge status="review" />}
            {moderationStatus === "suspended" && (
              <span className="mod-pill is-suspended">
                {t("mod.status.suspended")}
              </span>
            )}
            {view.status && view.status !== "approved" && (
              <span className="team-notice">
                {t(
                  view.status === "pending"
                    ? "teams.pending"
                    : "teams.rejected",
                )}
              </span>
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
            <span className="team-tag">{tag}</span> · {view.subtitle}
          </p>
          {team?.frozen && (
            <p className="team-notice">{t("handover.frozen")}</p>
          )}
          {moderationStatus === "review" && (
            <p className="team-notice">{t("team.reviewNotice")}</p>
          )}
          {moderationStatus === "suspended" && (
            <p className="team-notice is-danger">
              {t(
                view.status
                  ? "team.suspendedVisibility"
                  : "team.suspendedNotice",
              )}
              {team && (
                <SanctionExpiry expiresAt={team.suspendedUntil ?? null} />
              )}
            </p>
          )}
        </div>
        {edit && (
          <button className="button team-hero-action" onClick={edit}>
            <Settings size={17} aria-hidden="true" />
            {t(
              team?.status === "approved"
                ? "roster.settings"
                : "teams.resubmit",
            )}
          </button>
        )}
        {view.recruiting && !team && (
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
      {team ? (
        roster
      ) : (
        <section className="home-block">
          <h2 className="section-title">
            {t("teams.roster")}
            <span className="roster-count" aria-hidden="true">
              {view.members.length}
              /5
            </span>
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
                          <Crown
                            size={14}
                            aria-label={t("teams.roleCaptain")}
                          />
                        )}
                        {member.name}
                      </strong>
                      <small>{member.role}</small>
                    </div>
                  </>
                );
                return (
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
      )}
      {team?.status === "approved" && team.moderationStatus !== "suspended" && (
        <TeamHistory key={`${team.name}:${team.tag}`} teamId={team.id} />
      )}
      {matches.length > 0 && (
        <section className="home-block">
          <h2 className="section-title">{t("team.matches")}</h2>
          <div className="match-list">
            {matches.map((match) => {
              const other = getShowcaseTeam(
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
                  <small>{t("cmp.bestOf", { count: match.bestOf })}</small>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {moderation && role === "admin" && moderation.alerts.length > 0 && (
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

function TeamUnavailable({
  error,
  retry,
}: {
  error?: string;
  retry?: () => void;
}) {
  const { t } = useLocale();
  return (
    <div className="empty-state">
      <Users size={32} />
      {error && error !== "NOT_FOUND" && retry ? (
        <>
          <Alert code={error} />
          <button className="button" onClick={retry}>
            {t("common.retry")}
          </button>
        </>
      ) : (
        <h1>{t("teams.notFound")}</h1>
      )}
      <Link to="/teams" className="button button-secondary">
        {t("nav.teams")}
      </Link>
    </div>
  );
}

export function TeamPage() {
  const { id = "" } = useParams();
  const { t, date } = useLocale();
  const { request, account } = useSession();
  const [team, setTeam] = useState<TeamDetails | null>(null);
  const [editing, setEditing] = useState<TeamDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const demo = useDemoMode();
  const showcase = demo ? findShowcaseTeam(id) : undefined;
  useEffect(() => {
    if (showcase) return;
    const controller = new AbortController();
    request<{ team: TeamDetails }>(`/teams/${encodeURIComponent(id)}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setTeam(result.team);
        setError("");
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setTeam(null);
        setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, request, showcase, account, revision]);
  function refresh() {
    setLoading(true);
    setRevision((value) => value + 1);
  }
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
  if (!account && error === "NOT_FOUND")
    return (
      <div className="empty-state">
        <Users size={32} />
        <h1>{t("teams.loginRequired")}</h1>
        <p>{t("teams.loginRequiredHelp")}</p>
        <Link to="/login" className="button">
          {t("auth.login")}
        </Link>
      </div>
    );
  if (loading && !team) return <Loading />;
  if (!team) return <TeamUnavailable error={error} retry={refresh} />;
  return (
    <>
      <Profile
        team={team}
        roster={
          !team.archivedAt && (
            <>
              <TeamRoster team={team} refresh={refresh} loading={loading} />
              {!team.locked && (
                <TeamHandover team={team} refresh={refresh} loading={loading} />
              )}
            </>
          )
        }
        adminRail={
          account?.isAdmin &&
          team.adminModeration && (
            <StoredTeamAdminRail
              team={{
                id: team.id,
                name: team.name,
                tag: team.tag,
                status: team.moderationStatus,
                suspendedUntil: team.suspendedUntil ?? null,
                ...team.adminModeration,
              }}
              hasCaptain={!team.frozen}
              refresh={refresh}
              loading={loading}
            />
          )
        }
        edit={
          !team.locked &&
          !team.archivedAt &&
          account?.id === team.captainId &&
          (team.status === "rejected" ||
            (team.status === "approved" &&
              team.moderationStatus !== "suspended"))
            ? () => setEditing(team)
            : undefined
        }
        view={{
          id: team.id,
          name: team.name,
          tag: team.tag,
          game: team.game,
          captainId: team.captainId,
          status: team.status,
          moderationStatus: team.moderationStatus,
          recruiting: team.recruiting,
          iconPixels: team.iconPixels,
          subtitle: team.archivedAt
            ? t("roster.archived", { date: date(team.archivedAt) })
            : `${
                team.captainUsername === null
                  ? t("teams.captainUnavailable")
                  : t("teams.captain", { name: team.captainUsername })
              } · ${t("teams.created", { date: date(team.createdAt) })}`,
          members: [],
        }}
      />
      {editing && account?.id === team.captainId && (
        <CreateTeamDialog
          team={editing}
          close={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </>
  );
}
