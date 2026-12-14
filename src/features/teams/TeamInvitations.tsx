import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Ticket } from "lucide-react";
import type { TeamDetails } from "../../../shared/contracts";
import type { IssuedInvitation } from "../../../shared/roster";
import { useSession } from "../../app/contexts";
import { showFlash } from "../../components/Flash";
import { Alert, Dialog, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json, RequestError } from "../../lib/api";
import { clearInvitation, saveInvitation } from "../../lib/drafts";
import { gameLabels } from "../showcase";

type Preview = Pick<TeamDetails, "id" | "name" | "tag" | "game">;

function invitationCode(input: string) {
  const value = input.trim();
  const linkPrefix = `${location.origin}/teams#invite=`;
  const code = value.startsWith(linkPrefix)
    ? value.slice(linkPrefix.length)
    : value;
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(code)
    ? code.toLowerCase()
    : "";
}

export function JoinTeamDialog({
  initial,
  close,
}: {
  initial: string;
  close: () => void;
}) {
  const { t } = useLocale();
  const { account, request } = useSession();
  const navigate = useNavigate();
  const [value, setValue] = useState(initial);
  const [preview, setPreview] = useState<Preview | null>(null);
  const action = useAction();
  function submit(event: FormEvent) {
    event.preventDefault();
    const code = invitationCode(value);
    if (!code) {
      action.setError("invitation_invalid");
      return;
    }
    if (!account) {
      if (!saveInvitation(code)) {
        action.setError("invitation_storage");
        return;
      }
      navigate("/login?next=/teams", { replace: true });
      return;
    }
    void action.run(async () => {
      if (!preview) {
        const { team } = await request<{ team: Preview }>(
          "/team-invitations/preview",
          json("POST", { code }),
        );
        setPreview(team);
        return;
      }
      const { teamId } = await request<{ teamId: string }>(
        "/team-invitations/join",
        json("POST", { code }),
      );
      clearInvitation(account.id);
      showFlash("roster.joined", { name: preview.name });
      navigate(`/teams/${teamId}`, { replace: true });
    });
  }
  return (
    <Dialog title={t("roster.join")} close={() => !action.busy && close()}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("roster.enterCode")}
          <input
            required
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={512}
            value={value}
            disabled={action.busy}
            onChange={(event) => {
              setValue(event.target.value);
              setPreview(null);
              action.setError("");
            }}
          />
        </label>
        {preview ? (
          <div className="invite-preview" role="status">
            <span className="team-tag">{preview.tag}</span>
            <strong>{preview.name}</strong>
            {preview.game && (
              <span className="game-chip">{gameLabels[preview.game]}</span>
            )}
          </div>
        ) : (
          <small className="muted">
            {t(account ? "roster.checkHelp" : "roster.signIn")}
          </small>
        )}
        {preview && <p>{t("roster.confirmJoin", { name: preview.name })}</p>}
        <Alert code={action.error} />
        <button className="button" disabled={action.busy || !value.trim()}>
          {t(
            !account
              ? "auth.login"
              : preview
                ? "roster.confirm"
                : "roster.check",
          )}
        </button>
      </form>
    </Dialog>
  );
}

function CopyField({ value, link }: { value: string; link?: boolean }) {
  const { t } = useLocale();
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <div className="roster-copy">
      <label>
        {t(link ? "roster.link" : "roster.code")}
        <input
          readOnly
          value={value}
          onFocus={(event) => event.target.select()}
        />
      </label>
      <button className="button button-secondary" type="button" onClick={copy}>
        <Copy size={16} aria-hidden="true" />
        {t(link ? "roster.copyLink" : "roster.copyCode")}
      </button>
      {status && (
        <small role="status">
          {t(status === "copied" ? "roster.copied" : "roster.copyHelp")}
        </small>
      )}
    </div>
  );
}

function InvitationDialog({
  team,
  refresh,
  close,
  loading,
}: InvitationProps & { close: () => void }) {
  const { request } = useSession();
  const { t, date } = useLocale();
  const [issued, setIssued] = useState<IssuedInvitation | null>(null);
  const action = useAction();
  const active = loading && issued ? issued : team.invitation;
  const full = !team.starterPlaces && !team.substitutePlaces;
  const busy = action.busy || loading;
  const path = `/teams/${team.id}/invitations`;
  function change(revoke: boolean) {
    void action.run(async () => {
      try {
        if (revoke && active) {
          await request(`${path}/${active.id}`, json("DELETE"));
          showFlash("roster.revoked");
          close();
        } else {
          const result = await request<{ invitation: IssuedInvitation }>(
            path,
            json("POST", { expectedId: active?.id ?? null }),
          );
          setIssued(result.invitation);
        }
        refresh();
      } catch (failure) {
        if (failure instanceof RequestError && failure.status === 409) {
          setIssued(null);
          refresh();
        }
        throw failure;
      }
    });
  }
  return (
    <Dialog title={t("roster.invite")} close={() => !action.busy && close()}>
      <div className="form-stack">
        <p>{t("roster.inviteHelp", { name: team.name })}</p>
        {active && (
          <small className="muted">
            {t("roster.expires", {
              date: date(active.expiresAt, {
                timeStyle: "short",
                timeZone: "UTC",
              }),
            })}
          </small>
        )}
        {issued && active?.id === issued.id && (
          <div className="form-stack" key={issued.id}>
            <p className="team-notice" role="status">
              {t("roster.private")}
            </p>
            <CopyField value={issued.code} />
            <CopyField
              value={`${location.origin}/teams#invite=${issued.code}`}
              link
            />
          </div>
        )}
        {active && <small className="muted">{t("roster.replaceHelp")}</small>}
        <Alert code={action.error} />
        <div className="button-row">
          {!full && !team.locked && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => change(false)}
            >
              {t(active ? "roster.replace" : "roster.issue")}
            </button>
          )}
          {active && (
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => change(true)}
            >
              {t("roster.revoke")}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

type InvitationProps = {
  team: TeamDetails;
  refresh: () => void;
  loading: boolean;
};
export function TeamInvitations(props: InvitationProps) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button"
        onClick={() => setOpen(true)}
        disabled={props.loading}
      >
        <Ticket size={17} aria-hidden="true" />
        {t(props.team.invitation ? "roster.manageInvite" : "roster.invite")}
      </button>
      {open && <InvitationDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
