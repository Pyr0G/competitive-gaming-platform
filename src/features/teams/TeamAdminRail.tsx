import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Ban,
  Eye,
  Pencil,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { showFlash } from "../../components/Flash";
import { Dialog } from "../../components/ui";
import { useLocale } from "../../i18n";
import { alertDeadlines, alertTemplates } from "../preview/templates";
import { patchModeration, sendAlert, useModeration } from "../preview/store";

type Props = { teamId: string; name: string; tag: string };

function EditDialog({
  teamId,
  name,
  tag,
  close,
}: Props & { close: () => void }) {
  const { t } = useLocale();
  const [nextName, setNextName] = useState(name);
  const [nextTag, setNextTag] = useState(tag);
  function submit(event: FormEvent) {
    event.preventDefault();
    patchModeration(teamId, (current) => ({
      ...current,
      name: nextName.trim(),
      tag: nextTag.trim().toUpperCase(),
    }));
    showFlash("admin.rail.edited");
    close();
  }
  return (
    <Dialog title={t("admin.rail.edit")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("teams.name")}
          <input
            required
            minLength={3}
            maxLength={32}
            value={nextName}
            onChange={(event) => setNextName(event.target.value)}
          />
        </label>
        <label>
          {t("teams.tag")}
          <input
            required
            minLength={2}
            maxLength={5}
            value={nextTag}
            onChange={(event) => setNextTag(event.target.value.toUpperCase())}
          />
        </label>
        <button className="button">{t("common.save")}</button>
      </form>
    </Dialog>
  );
}

function AlertDialog({ teamId, close }: { teamId: string; close: () => void }) {
  const { t } = useLocale();
  const [template, setTemplate] = useState<string>(alertTemplates[0].id);
  const [message, setMessage] = useState(t(alertTemplates[0].text));
  const [hours, setHours] = useState<number>(alertTemplates[0].hours);
  function pick(id: string) {
    const chosen = alertTemplates.find((item) => item.id === id);
    setTemplate(id);
    if (chosen) {
      setMessage(t(chosen.text));
      setHours(chosen.hours);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    sendAlert(teamId, {
      template,
      message: message.trim(),
      deadlineHours: hours,
    });
    showFlash("admin.rail.alertSent");
    close();
  }
  return (
    <Dialog title={t("admin.rail.alert")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("alert.template")}
          <select
            value={template}
            onChange={(event) => pick(event.target.value)}
          >
            {alertTemplates.map((item) => (
              <option key={item.id} value={item.id}>
                {t(item.text)}
              </option>
            ))}
            <option value="custom">{t("alert.custom")}</option>
          </select>
        </label>
        <label>
          {t("alert.message")}
          <textarea
            required
            minLength={10}
            maxLength={400}
            rows={4}
            value={message}
            onChange={(event) => {
              setTemplate("custom");
              setMessage(event.target.value);
            }}
          />
        </label>
        <label>
          {t("alert.deadline")}
          <select
            value={hours}
            onChange={(event) => setHours(Number(event.target.value))}
          >
            {alertDeadlines.map((item) => (
              <option key={item} value={item}>
                {t("alert.hours", { count: item })}
              </option>
            ))}
          </select>
        </label>
        <button className="button">
          <Send size={16} />
          {t("alert.send")}
        </button>
      </form>
    </Dialog>
  );
}

function DeleteDialog({
  teamId,
  name,
  close,
}: Pick<Props, "teamId" | "name"> & { close: () => void }) {
  const { t } = useLocale();
  const navigate = useNavigate();
  return (
    <Dialog title={t("admin.rail.delete")} close={close}>
      <div className="form-stack">
        <p>{t("admin.rail.deleteConfirm", { name })}</p>
        <div className="button-row">
          <button
            className="button button-danger"
            onClick={() => {
              patchModeration(teamId, (current) => ({
                ...current,
                deleted: true,
              }));
              showFlash("admin.rail.deleted", { name });
              close();
              navigate("/teams");
            }}
          >
            <Trash2 size={16} />
            {t("admin.rail.deleteNow")}
          </button>
          <button className="button button-secondary" onClick={close}>
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function TeamAdminRail({ teamId, name, tag }: Props) {
  const { t } = useLocale();
  const moderation = useModeration(teamId);
  const [dialog, setDialog] = useState<"edit" | "alert" | "delete" | null>(
    null,
  );
  const suspended = moderation.status === "suspended";
  const review = moderation.status === "review";
  return (
    <>
      <div
        className="admin-rail"
        role="toolbar"
        aria-label={t("admin.rail.title")}
      >
        <span className="admin-rail-title">
          <ShieldAlert size={16} aria-hidden="true" />
          {t("admin.rail.title")}
          <small>{t("admin.rail.local")}</small>
        </span>
        <div className="admin-rail-actions">
          <button onClick={() => setDialog("edit")}>
            <Pencil size={15} />
            {t("admin.rail.edit")}
          </button>
          <button
            className={review ? "is-on" : ""}
            aria-pressed={review}
            onClick={() =>
              patchModeration(teamId, (current) => ({
                ...current,
                status: review ? "active" : "review",
              }))
            }
          >
            <Eye size={15} />
            {t(review ? "admin.rail.clearReview" : "admin.rail.review")}
          </button>
          <button
            className={suspended ? "is-on" : ""}
            aria-pressed={suspended}
            onClick={() =>
              patchModeration(teamId, (current) => ({
                ...current,
                status: suspended ? "active" : "suspended",
              }))
            }
          >
            {suspended ? <RotateCcw size={15} /> : <Ban size={15} />}
            {t(suspended ? "admin.rail.restore" : "admin.rail.suspend")}
          </button>
          <button onClick={() => setDialog("alert")}>
            <Send size={15} />
            {t("admin.rail.alert")}
          </button>
          <button className="is-danger" onClick={() => setDialog("delete")}>
            <Trash2 size={15} />
            {t("admin.rail.delete")}
          </button>
        </div>
      </div>
      {dialog === "edit" && (
        <EditDialog
          teamId={teamId}
          name={moderation.name ?? name}
          tag={moderation.tag ?? tag}
          close={() => setDialog(null)}
        />
      )}
      {dialog === "alert" && (
        <AlertDialog teamId={teamId} close={() => setDialog(null)} />
      )}
      {dialog === "delete" && (
        <DeleteDialog
          teamId={teamId}
          name={moderation.name ?? name}
          close={() => setDialog(null)}
        />
      )}
    </>
  );
}
