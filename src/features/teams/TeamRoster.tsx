import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Crown, LockKeyhole, SlidersHorizontal } from "lucide-react";
import type { TeamDetails, TeamMember } from "../../../shared/contracts";
import {
  rosterPositions,
  starterLimit,
  substituteLimit,
} from "../../../shared/roster";
import { useSession } from "../../app/contexts";
import { showFlash } from "../../components/Flash";
import { Alert, Avatar, Dialog, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json, RequestError } from "../../lib/api";
import { TeamInvitations } from "./TeamInvitations";

type Props = {
  team: TeamDetails;
  refresh: () => void;
  loading: boolean;
};

type Change =
  | { kind: "position" | "remove" | "leave"; member: TeamMember }
  | { kind: "close" };

function RosterDialog({
  team,
  refresh,
  loading,
  initial,
  close,
}: Props & { initial: Change; close: () => void }) {
  const { t } = useLocale();
  const { request } = useSession();
  const navigate = useNavigate();
  const action = useAction();
  const [change, setChange] = useState(initial);
  const [swapId, setSwapId] = useState("");
  const busy = action.busy || loading;
  const { kind } = change;
  const member = kind === "close" ? null : change.member;
  const target = member?.position === "starter" ? "substitute" : "starter";
  const partners = team.members.filter((player) => player.position === target);
  const canMove =
    target === "starter"
      ? team.captainOptions?.canMoveToStarter
      : team.captainOptions?.canMoveToSubstitute;
  const swap = partners.find((player) => player.id === swapId);
  const title =
    kind === "position"
      ? t("roster.manage", { name: change.member.username })
      : t(`roster.${kind}`);
  const mustSwap = !canMove && !swap;
  function submit() {
    void action.run(async () => {
      const body =
        kind === "close"
          ? { name: team.name, tag: team.tag }
          : {
              joinedAt: change.member.joinedAt,
              ...(kind !== "leave" && { memberId: change.member.id }),
              ...(kind === "position" && { position: target }),
              ...(kind === "position" &&
                swap && { swapWith: swap.id, swapJoinedAt: swap.joinedAt }),
            };
      try {
        await request(`/teams/${team.id}/${kind}`, json("POST", body));
      } catch (failure) {
        if (failure instanceof RequestError && failure.status === 409)
          refresh();
        throw failure;
      }
      close();
      showFlash(
        kind === "close"
          ? "roster.closed"
          : kind === "leave"
            ? "roster.left"
            : "roster.saved",
      );
      if (kind === "close" || kind === "leave")
        navigate("/teams", { replace: true });
      else refresh();
    });
  }
  return (
    <Dialog title={title} close={() => !action.busy && close()}>
      <div className="form-stack">
        {kind === "position" ? (
          <>
            <p>
              {t("roster.current", {
                position: t(`roster.${change.member.position}`),
              })}
            </p>
            {partners.length > 0 && (
              <label>
                {t("roster.swap")}
                <select
                  value={swapId}
                  onChange={(event) => setSwapId(event.target.value)}
                  disabled={busy}
                >
                  <option value="">
                    {t(canMove ? "roster.emptyPlace" : "roster.chooseSwap")}
                  </option>
                  {partners.map((player) => (
                    <option value={player.id} key={player.id}>
                      {player.username}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mustSwap && !partners.length && (
              <small className="muted">{t("roster.noSpace")}</small>
            )}
            <button
              type="button"
              className="button"
              disabled={busy || mustSwap}
              onClick={submit}
            >
              {t(target === "starter" ? "roster.start" : "roster.bench")}
            </button>
            {change.member.role === "member" && (
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={() => {
                  action.setError("");
                  setChange({ kind: "remove", member: change.member });
                }}
              >
                {t("roster.remove")}
              </button>
            )}
          </>
        ) : (
          <>
            <p>
              {t(`roster.${kind}Confirm`, {
                team: team.name,
                name: member?.username ?? "",
              })}
            </p>
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={close}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="button button-danger"
                disabled={busy}
                onClick={submit}
              >
                {title}
              </button>
            </div>
          </>
        )}
        <Alert code={action.error} />
      </div>
    </Dialog>
  );
}

function Recruitment({ team, loading, refresh }: Props) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const open = team.recruitmentOpen;
  function toggle() {
    void action.run(async () => {
      try {
        await request(
          `/teams/${team.id}/recruitment`,
          json("PATCH", { recruiting: !open }),
        );
        showFlash("common.saved");
      } finally {
        refresh();
      }
    });
  }
  return (
    <div className="roster-recruitment">
      <div>
        <strong>{t(open ? "roster.open" : "roster.closedRecruitment")}</strong>
        <p className="muted">{t("roster.recruitmentHelp")}</p>
      </div>
      <button
        type="button"
        className="button button-secondary"
        disabled={loading || action.busy}
        onClick={toggle}
      >
        {t(open ? "roster.stop" : "roster.recruit")}
      </button>
      <Alert code={action.error} />
    </div>
  );
}

export function TeamRoster(props: Props) {
  const { team, loading } = props;
  const { account } = useSession();
  const { t, date, number } = useLocale();
  const [change, setChange] = useState<Change | null>(null);
  const captain = account?.id === team.captainId;
  const me = team.members.find((member) => member.id === account?.id);
  const approved =
    team.status === "approved" && team.moderationStatus !== "suspended";
  const canEdit = captain && approved && !team.locked;
  const canInvite =
    canEdit && team.game && (team.starterPlaces || team.substitutePlaces);
  return (
    <section
      className="home-block team-roster"
      aria-labelledby="team-roster-title"
    >
      <div className="roster-heading">
        <h2 className="section-title" id="team-roster-title">
          {t("teams.roster")}
          <span className="roster-count" aria-hidden="true">
            {number(team.memberCount)}
          </span>
        </h2>
        {(canInvite || team.invitation) && <TeamInvitations {...props} />}
      </div>
      {team.locked && (
        <p className="team-notice roster-lock">
          <LockKeyhole size={18} aria-hidden="true" />
          {t("roster.lock")}
        </p>
      )}
      {!team.members.length && (
        <p className="muted">{t("teams.rosterEmpty")}</p>
      )}
      <div className="roster-columns">
        {rosterPositions.map((position) => {
          const starter = position === "starter";
          const players = team.members.filter(
            (member) => member.position === position,
          );
          const places = starter ? team.starterPlaces : team.substitutePlaces;
          const limit = starter ? starterLimit : substituteLimit;
          return (
            <section key={position} className="roster-group">
              <header>
                <h3>{t(starter ? "roster.starters" : "roster.substitutes")}</h3>
                <small>{t("roster.places", { places, limit })}</small>
              </header>
              {players.map((member) => (
                <div className="roster-card" key={member.id}>
                  <Link to={`/players/${member.id}`} className="roster-player">
                    <Avatar name={member.username} />
                    <div>
                      <strong>
                        {member.role === "captain" && (
                          <Crown size={15} aria-hidden="true" />
                        )}
                        {member.username}
                      </strong>
                      <small>
                        {t(
                          member.role === "captain"
                            ? "teams.roleCaptain"
                            : "teams.roleMember",
                        )}{" "}
                        · {date(member.joinedAt)}
                      </small>
                    </div>
                  </Link>
                  {canEdit && (
                    <button
                      className="icon-button"
                      disabled={loading}
                      type="button"
                      aria-label={t("roster.manage", { name: member.username })}
                      title={t("roster.manage", { name: member.username })}
                      onClick={() => setChange({ kind: "position", member })}
                    >
                      <SlidersHorizontal size={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
              {!players.length && (
                <small className="muted">{t("roster.unassigned")}</small>
              )}
            </section>
          );
        })}
      </div>
      {canEdit &&
        (team.game ? (
          <Recruitment {...props} />
        ) : (
          <p className="team-notice">{t("roster.needGame")}</p>
        ))}
      {!team.locked &&
        (captain ? (
          <div className="roster-departure">
            <small className="muted">{t("roster.transferFirst")}</small>
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={loading}
              onClick={() => setChange({ kind: "close" })}
            >
              {t("roster.close")}
            </button>
          </div>
        ) : (
          me && (
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={loading}
              onClick={() => setChange({ kind: "leave", member: me })}
            >
              {t("roster.leave")}
            </button>
          )
        ))}
      {change && (
        <RosterDialog
          {...props}
          initial={change}
          close={() => setChange(null)}
        />
      )}
    </section>
  );
}
