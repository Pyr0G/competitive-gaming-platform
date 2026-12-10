import { useState, type FormEvent } from "react";
import { useSession } from "../../app/contexts";
import { Alert, Dialog, Loading, useAction } from "../../components/ui";
import { retainedPlayerName, useLocale, type MessageKey } from "../../i18n";
import {
  alertDeadlineHours,
  alertTemplates,
  type AlertTemplate,
  type ModeratedTeam,
  type TeamStatus,
} from "../../../shared/moderation";
import { changeTeamStatus, deleteTeam, editTeam, sendTeamAlert } from "./api";
import { RequestError } from "../../lib/api";
import { PageControls } from "./PageControls";
import { useModerationList } from "./useModerationList";

export type DialogKind =
  | "edit"
  | "review"
  | "clearReview"
  | "suspend"
  | "restore"
  | "alert"
  | "history"
  | "delete";

interface DialogProps {
  team: ModeratedTeam;
  close: () => void;
  done: (message: MessageKey) => void;
}

const statusTargets = {
  review: "review",
  clearReview: "active",
  suspend: "suspended",
  restore: "active",
} as const satisfies Record<string, TeamStatus>;

const presetHours: Record<AlertTemplate, number> = {
  rename: 24,
  logo: 24,
  roster: 48,
  conduct: 72,
  custom: 72,
};

function ReasonField({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  const { t } = useLocale();
  return (
    <label>
      {t("mod.field.reason")}
      <textarea
        rows={3}
        required
        minLength={3}
        maxLength={1000}
        value={value}
        onChange={(event) => change(event.target.value)}
      />
    </label>
  );
}

export function EditDialog({ team, close, done }: DialogProps) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const [name, setName] = useState(team.name);
  const [tag, setTag] = useState(team.tag);
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const change: { name?: string; tag?: string } = {};
    if (name !== team.name) change.name = name;
    if (tag !== team.tag) change.tag = tag;
    void action.run(async () => {
      await editTeam(request, team.id, change, reason);
      done("mod.saved");
    });
  }
  return (
    <Dialog title={t("mod.dialog.edit")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <Alert code={action.error} />
        <label>
          {t("mod.field.name")}
          <input
            required
            minLength={3}
            maxLength={32}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label>
          {t("mod.field.tag")}
          <input
            required
            minLength={2}
            maxLength={5}
            value={tag}
            onChange={(event) => setTag(event.target.value)}
          />
        </label>
        <ReasonField value={reason} change={setReason} />
        <button
          className="button"
          disabled={action.busy || (name === team.name && tag === team.tag)}
        >
          {t(action.busy ? "common.saving" : "common.save")}
        </button>
      </form>
    </Dialog>
  );
}

export function StatusDialog({
  kind,
  team,
  close,
  done,
  refresh,
}: DialogProps & { kind: keyof typeof statusTargets; refresh: () => void }) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      try {
        await changeTeamStatus(request, team, statusTargets[kind], reason);
      } catch (failure) {
        if (failure instanceof RequestError && failure.status === 409)
          refresh();
        throw failure;
      }
      done("mod.saved");
    });
  }
  return (
    <Dialog title={t(`mod.dialog.${kind}`)} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <Alert code={action.error} />
        <p className="muted">
          {team.name} [{team.tag}]
        </p>
        <ReasonField value={reason} change={setReason} />
        <button
          className="button"
          disabled={action.busy || action.error === "CONFLICT"}
        >
          {t(action.busy ? "common.saving" : "mod.confirm")}
        </button>
      </form>
    </Dialog>
  );
}

export function AlertDialog({ team, close, done }: DialogProps) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const [template, setTemplate] = useState<AlertTemplate>("rename");
  const [message, setMessage] = useState(t("mod.preset.rename"));
  const [deadline, setDeadline] = useState<number>(presetHours.rename);
  function choose(next: AlertTemplate) {
    setTemplate(next);
    setMessage(t(`mod.preset.${next}`));
    setDeadline(presetHours[next]);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      await sendTeamAlert(request, team.id, {
        template,
        message,
        deadlineHours: deadline,
      });
      done("mod.alertSent");
    });
  }
  return (
    <Dialog title={t("mod.dialog.alert")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <Alert code={action.error} />
        <label>
          {t("mod.field.template")}
          <select
            value={template}
            onChange={(event) => choose(event.target.value as AlertTemplate)}
          >
            {alertTemplates.map((item) => (
              <option key={item} value={item}>
                {t(`mod.template.${item}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("mod.field.message")}
          <textarea
            rows={4}
            required
            minLength={10}
            maxLength={600}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
        </label>
        <label>
          {t("mod.field.deadline")}
          <select
            value={deadline}
            onChange={(event) => setDeadline(Number(event.target.value))}
          >
            {alertDeadlineHours.map((hours) => (
              <option key={hours} value={hours}>
                {t("mod.hours", { count: hours })}
              </option>
            ))}
          </select>
        </label>
        <button className="button" disabled={action.busy}>
          {t("mod.action.alert")}
        </button>
      </form>
    </Dialog>
  );
}

export function DeleteDialog({ team, close, done }: DialogProps) {
  const { t } = useLocale();
  const { request } = useSession();
  const action = useAction();
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      await deleteTeam(request, team.id, reason);
      done("mod.deleted");
    });
  }
  return (
    <Dialog title={t("mod.dialog.delete")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <Alert code={action.error} />
        <p className="mod-warning">
          {t("mod.deleteWarning", { name: team.name })}
        </p>
        <ReasonField value={reason} change={setReason} />
        <button className="button button-danger" disabled={action.busy}>
          {t("mod.action.delete")}
        </button>
      </form>
    </Dialog>
  );
}

export function HistoryDialog({
  team,
  close,
}: Pick<DialogProps, "team" | "close">) {
  const { t, date } = useLocale();
  const page = useModerationList(`/admin/teams/${team.id}/alerts`, "alerts");
  const { rows: alerts, loading, error } = page;
  const stamp = (value: string) =>
    date(value, { dateStyle: "medium", timeStyle: "short" });
  return (
    <Dialog title={t("mod.dialog.history")} close={close}>
      <div className="form-stack">
        <Alert code={error} />
        {loading && !alerts.length && <Loading />}
        {!loading && !error && !alerts.length && (
          <p className="muted">{t("mod.history.empty")}</p>
        )}
        <ul className="mod-history">
          {alerts.map((alert) => (
            <li key={alert.id}>
              <strong>{t(`mod.template.${alert.template}`)}</strong>
              <p>{alert.message}</p>
              <small>
                {t("mod.history.sent", {
                  date: stamp(alert.createdAt),
                  name: retainedPlayerName(alert.senderUsername, t),
                })}
              </small>
              <small>
                {t("mod.history.deadline", { date: stamp(alert.deadlineAt) })}
              </small>
              <small className={alert.acknowledgedAt ? "is-ok" : "is-pending"}>
                {alert.acknowledgedAt
                  ? t("mod.history.acknowledged", {
                      date: stamp(alert.acknowledgedAt),
                    })
                  : t("mod.history.pending")}
              </small>
            </li>
          ))}
        </ul>
        <PageControls {...page} />
      </div>
    </Dialog>
  );
}
