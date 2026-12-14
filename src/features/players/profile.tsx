import { useEffect, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import {
  BadgeCheck,
  MessageCircle,
  Settings,
  ShieldBan,
  UserRound,
  Users,
} from "lucide-react";
import type {
  FaceitProfile,
  GamingProfile,
  Player,
  PlayerResponse,
  PlayerTeamsResponse,
} from "../../../shared/contracts";
import { json, RequestError } from "../../lib/api";
import { useLocale } from "../../i18n";
import { useSession, useChat } from "../../app/contexts";
import { Avatar, Alert, useAction, Loading, Dialog } from "../../components/ui";
import { PlayerHistory } from "../history/History";
import { GamingProfileDetails } from "./gaming";
import { FaceitDetails } from "./faceit";
import { samplePlayerStats, winRatio } from "./player-stats";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useDemoMode } from "../../lib/demo-mode";
import { TeamIcon } from "../teams/team-icon";
import { gameLabels } from "../showcase/format";
import { VerifiedAccountBadges } from "../extensions/game-accounts";

export function ProfilePage() {
  const { id } = useParams();
  const { account, request } = useSession();
  const { t, date, number } = useLocale();
  const chat = useChat();
  const [player, setPlayer] = useState<Player | null>(null);
  const [gaming, setGaming] = useState<GamingProfile | null>(null);
  const [faceit, setFaceit] = useState<FaceitProfile | null>(null);
  const [relationship, setRelationship] = useState<{
    blockedByMe: boolean;
    blockedByOther: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [membership, setMembership] = useState<
    (PlayerTeamsResponse & { viewer: typeof account }) | null
  >(null);
  const demo = useDemoMode();
  const action = useAction();
  const teamAction = useAction();
  const [leaving, setLeaving] = useState<
    PlayerTeamsResponse["teams"][number] | null
  >(null);
  useEffect(() => {
    const controller = new AbortController();
    request<PlayerResponse>(`/players/${encodeURIComponent(id || "")}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setPlayer(result.player);
          setGaming(result.gaming);
          setFaceit(result.faceit);
          setRelationship(result.relationship);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, request]);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    request<PlayerTeamsResponse>(`/players/${encodeURIComponent(id)}/teams`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted)
          setMembership({ viewer: account, ...result });
      })
      .catch(() => {
        if (!controller.signal.aborted) setMembership(null);
      });
    return () => controller.abort();
  }, [id, request, account]);
  if (loading) return <Loading />;
  if (!player)
    return (
      <div className="empty-state">
        <UserRound size={32} />
        <h1>{t("profile.notFound")}</h1>
        <Alert code={error} />
      </div>
    );
  const conversation = chat.conversations.find(
    (item) => item.player.id === player.id,
  );
  const blockedByMe =
    conversation?.blockedByMe ?? relationship?.blockedByMe ?? false;
  const blockedByOther =
    conversation?.blockedByOther ?? relationship?.blockedByOther ?? false;
  const isSelf = account?.id === player.id;
  const teams = membership?.viewer === account ? membership.teams : null;
  const games = [...new Set(teams?.map((team) => team.game))];
  const stats = demo ? samplePlayerStats(player.id) : null;
  const rate = stats ? winRatio(stats.wins, stats.losses) : null;
  return (
    <div className="page-container profile-page player-card-page">
      <section className="player-card">
        <ArtBackdrop variant="tactical" tone="red" />
        <div className="player-card-shade" />
        <div className="player-card-main">
          <div className="player-card-avatar">
            <Avatar name={player.username} large />
          </div>
          <div className="player-card-identity">
            <div className="player-card-chips">
              {teams &&
                (games.length ? games : [null]).map((game) => (
                  <span className="game-chip" key={game ?? "unknown"}>
                    {game ? gameLabels[game] : t("playerCard.noGame")}
                  </span>
                ))}
              {faceit?.level ? (
                <span className="player-card-chip">
                  {t("playerCard.faceitLevel", { level: faceit.level })}
                </span>
              ) : null}
            </div>
            <h1>{player.username}</h1>
            <p className="muted">
              {t("profile.joined", { date: date(player.createdAt) })}
            </p>
            {teams?.map((team) =>
              team.hidden ? (
                <div className="player-card-team" key={team.id}>
                  <span>
                    {t("lineups.hiddenTeam")}
                    <small>
                      {team.game
                        ? gameLabels[team.game]
                        : t("playerCard.noGame")}{" "}
                      · {date(team.joinedAt)}
                    </small>
                  </span>
                  <button
                    className="text-button"
                    onClick={() => {
                      teamAction.setError("");
                      setLeaving(team);
                    }}
                  >
                    {t("roster.leave")}
                  </button>
                </div>
              ) : (
                <Link
                  key={team.id}
                  to={`/teams/${team.id}`}
                  className="player-card-team"
                >
                  <TeamIcon pixels={team.iconPixels} tag={team.tag} />
                  <span>
                    <strong>{team.name}</strong>
                    <small>
                      {t(
                        team.role === "captain"
                          ? "playerCard.captain"
                          : "playerCard.member",
                      )}{" "}
                      · {t(`roster.${team.position}`)}
                      {team.game && teams.length > 1
                        ? ` · ${gameLabels[team.game]}`
                        : ""}
                    </small>
                  </span>
                </Link>
              ),
            )}
            {teams?.length === 0 && (
              <span className="player-card-team is-empty">
                <Users size={18} aria-hidden="true" />
                {t("playerCard.noTeam")}
              </span>
            )}
            {teams && membership?.nextCursor && (
              <button
                className="text-button"
                disabled={teamAction.busy}
                onClick={() =>
                  void teamAction.run(async () => {
                    const page = await request<PlayerTeamsResponse>(
                      `/players/${player.id}/teams?cursor=${encodeURIComponent(membership.nextCursor!)}`,
                    );
                    setMembership((current) =>
                      current === membership
                        ? {
                            viewer: account,
                            teams: [
                              ...teams,
                              ...page.teams.filter(
                                (next) =>
                                  !teams.some((item) => item.id === next.id),
                              ),
                            ],
                            nextCursor: page.nextCursor,
                          }
                        : current,
                    );
                  })
                }
              >
                {t("common.more")}
              </button>
            )}
            {!leaving && <Alert code={teamAction.error} />}
          </div>
          <div className="player-card-actions">
            {isSelf ? (
              <Link to="/settings" className="button button-secondary">
                <Settings size={17} />
                {t("profile.self")}
              </Link>
            ) : (
              <button
                className="button"
                disabled={
                  action.busy ||
                  conversation?.unavailable ||
                  blockedByMe ||
                  blockedByOther
                }
                onClick={() => void action.run(() => chat.start(player.id))}
              >
                <MessageCircle size={18} />
                {t("profile.message")}
              </button>
            )}
          </div>
        </div>
        <div className="player-card-verified">
          <span className="player-card-label">{t("playerCard.verified")}</span>
          <VerifiedAccountBadges playerId={player.id} />
          {faceit?.nickname && faceit.status !== "unavailable" ? (
            <span className="verified-chip">
              <BadgeCheck size={15} aria-hidden="true" />
              FACEIT · {faceit.nickname}
            </span>
          ) : (
            <small className="muted">{t("playerCard.noVerified")}</small>
          )}
        </div>
        <dl className="player-card-stats">
          <div>
            <dt>{t("playerCard.wins")}</dt>
            <dd className="is-win">{stats ? number(stats.wins) : "–"}</dd>
          </div>
          <div>
            <dt>{t("playerCard.losses")}</dt>
            <dd className="is-loss">{stats ? number(stats.losses) : "–"}</dd>
          </div>
          <div>
            <dt>{t("playerCard.matches")}</dt>
            <dd>{stats ? number(stats.wins + stats.losses) : "–"}</dd>
          </div>
          <div className="player-card-rate">
            <dt>{t("playerCard.winRate")}</dt>
            <dd>
              <span
                className="rate-ring"
                style={{ "--rate": `${rate ?? 0}%` } as CSSProperties}
              >
                {rate === null ? "–" : `${rate}%`}
              </span>
            </dd>
          </div>
        </dl>
      </section>
      <Alert code={action.error} />
      {leaving && isSelf && (
        <Dialog
          title={t("roster.leave")}
          close={() => {
            if (!teamAction.busy) setLeaving(null);
          }}
        >
          <div className="form-stack">
            <p>
              {t("lineups.leaveConfirm", {
                game: leaving.game
                  ? gameLabels[leaving.game]
                  : t("playerCard.noGame"),
                date: date(leaving.joinedAt),
              })}
            </p>
            <Alert code={teamAction.error} />
            <div className="button-row">
              <button
                className="button button-secondary"
                disabled={teamAction.busy}
                onClick={() => setLeaving(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                className="button"
                disabled={teamAction.busy}
                onClick={() =>
                  void teamAction.run(async () => {
                    await request(
                      `/teams/${leaving.id}/leave`,
                      json("POST", { joinedAt: leaving.joinedAt }),
                    );
                    setMembership((current) =>
                      current
                        ? {
                            ...current,
                            teams: current.teams.filter(
                              (team) => team.id !== leaving.id,
                            ),
                          }
                        : null,
                    );
                    setLeaving(null);
                  })
                }
              >
                {t("roster.leave")}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      <div className="player-card-grid">
        <section className="panel public-profile">
          <div className="public-profile-content">
            <div className="profile-about">
              <h2>{t("profile.about")}</h2>
              <p className={player.bio ? "user-content" : "muted"}>
                {player.bio || t("profile.noBio")}
              </p>
            </div>
            {gaming && <GamingProfileDetails gaming={gaming} />}
            <FaceitDetails faceit={faceit} />
            {!isSelf && account && (
              <div className="profile-controls">
                <button
                  className="text-button"
                  onClick={() =>
                    void action.run(
                      async () => {
                        await request(
                          `/blocks/${player.id}`,
                          json(blockedByMe ? "DELETE" : "PUT"),
                        );
                        setRelationship({
                          blockedByMe: !blockedByMe,
                          blockedByOther,
                        });
                        chat.refresh();
                      },
                      blockedByMe ? "profile.unblocked" : "profile.blocked",
                    )
                  }
                  disabled={action.busy}
                >
                  <ShieldBan size={16} />
                  {t(blockedByMe ? "profile.unblock" : "profile.block")}
                </button>
                <small>{t("profile.blockHelp")}</small>
              </div>
            )}
            <Alert success code={action.success} />
          </div>
        </section>
        {stats ? (
          <section className="panel player-history">
            <header className="player-history-head">
              <h2>{t("playerCard.history")}</h2>
              <span className="demo-chip">{t("demo.badge")}</span>
            </header>
            <ol className="player-history-list">
              {stats.history.map((match) => (
                <li key={match.id} className={match.won ? "is-win" : "is-loss"}>
                  <b className="player-history-result">
                    {t(
                      match.won
                        ? "playerCard.resultWin"
                        : "playerCard.resultLoss",
                    )}
                  </b>
                  <TeamCrest
                    name={match.opponent}
                    tag={match.opponentTag}
                    size={30}
                  />
                  <span>
                    <strong>
                      {t("playerCard.versus", { team: match.opponent })}
                    </strong>
                    <small>
                      {match.map} · {date(match.playedAt)}
                    </small>
                  </span>
                  <b className="player-history-score">
                    {match.scoreFor} : {match.scoreAgainst}
                  </b>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <PlayerHistory playerId={player.id} />
        )}
      </div>
      {stats && <PlayerHistory playerId={player.id} />}
    </div>
  );
}
