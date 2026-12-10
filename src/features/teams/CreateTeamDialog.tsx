import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { TeamDetails, TeamSummary } from "../../../shared/contracts";
import { postBannerUrl } from "../../../shared/post-banner";
import { useSession } from "../../app/contexts";
import { TeamCrest, crestTag } from "../../components/art/TeamCrest";
import { showFlash } from "../../components/Flash";
import { Alert, Dialog, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json } from "../../lib/api";
import { readTeamDraft, saveTeamDraft } from "../../lib/drafts";
import { teamGamesStore } from "../funnel/drafts";
import { gameLabels, type Game } from "../showcase";
import { snapshotTeamIcon } from "./icon-snapshot";
import { TeamIcon } from "./team-icon";

const games: Game[] = ["cs2", "valorant"];

export function CreateTeamDialog({
  close,
  rejected,
  onResubmit,
}: {
  close: () => void;
  rejected?: TeamDetails;
  onResubmit?: (team: TeamDetails) => void;
}) {
  const { t } = useLocale();
  const { account, request, captureSession } = useSession();
  const navigate = useNavigate();
  const [draft] = useState(() =>
    rejected ? null : readTeamDraft(account?.id),
  );
  const [name, setName] = useState(rejected?.name ?? draft?.name ?? "");
  const [tag, setTag] = useState(rejected?.tag ?? draft?.tag ?? "");
  const [tagTouched, setTagTouched] = useState(
    Boolean(rejected?.tag || draft?.tag),
  );
  const [game, setGame] = useState<Game>(
    () =>
      (rejected && teamGamesStore.get()[rejected.id]) || draft?.game || "cs2",
  );
  const [iconUrl, setIconUrl] = useState(draft?.iconUrl ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [storedIcon, setStoredIcon] = useState(
    rejected?.iconPixels ?? draft?.iconPixels ?? null,
  );
  const action = useAction();
  const pendingSubmission = useRef<AbortController | null>(null);
  useEffect(() => () => pendingSubmission.current?.abort(), []);
  function dismiss() {
    pendingSubmission.current?.abort();
    close();
  }
  const iconReady = !iconUrl.trim() || Boolean(postBannerUrl(iconUrl));
  function changeName(value: string) {
    setName(value);
    if (!tagTouched) setTag(crestTag(value).slice(0, 5));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!iconReady) return;
    void action.run(async () => {
      const controller = new AbortController();
      pendingSubmission.current = controller;
      const isCurrentSession = captureSession();
      const iconPixels =
        file || iconUrl.trim()
          ? await snapshotTeamIcon(file, iconUrl, controller.signal)
          : storedIcon;
      if (controller.signal.aborted || !isCurrentSession()) return;
      if (!account) {
        if (!saveTeamDraft({ name, tag, game, iconUrl: "", iconPixels })) {
          action.setError("draft_storage");
          return;
        }
        navigate("/register?next=/teams");
        return;
      }
      const result = await request<{ team: TeamSummary }>(
        rejected ? `/teams/${rejected.id}/resubmit` : "/teams",
        {
          ...json("POST", { name, tag, iconPixels }),
          signal: controller.signal,
        },
      );
      teamGamesStore.update((games) => ({
        ...games,
        [result.team.id]: game,
      }));
      if (rejected) {
        onResubmit?.({ ...rejected, ...result.team });
        close();
        return;
      }
      showFlash("funnel.teamCreated", { name });
      close();
      navigate(`/teams/${result.team.id}`);
    });
  }
  const preview = (
    <div className="crest-preview">
      {storedIcon && !file && !iconUrl ? (
        <TeamIcon pixels={storedIcon} />
      ) : (
        <TeamCrest name={name || t("funnel.sampleName")} tag={tag} size={120} />
      )}
      <strong>{name || t("funnel.sampleName")}</strong>
      <span className="game-chip">{gameLabels[game]}</span>
    </div>
  );
  return (
    <Dialog
      title={t(rejected ? "teams.resubmit" : "teams.create")}
      close={dismiss}
      className="create-team"
    >
      <form className="form-stack create-team-grid" onSubmit={submit}>
        <div className="form-stack">
          <label>
            {t("teams.name")}
            <input
              required
              minLength={3}
              maxLength={32}
              value={name}
              onChange={(event) => changeName(event.target.value)}
            />
            <small>{t("teams.nameHelp")}</small>
          </label>
          <label>
            {t("teams.tag")}
            <input
              required
              minLength={2}
              maxLength={5}
              value={tag}
              onChange={(event) => {
                setTagTouched(true);
                setTag(event.target.value.toUpperCase());
              }}
            />
            <small>{t("teams.tagHelp")}</small>
          </label>
          <fieldset className="game-picker">
            <legend>{t("funnel.game")}</legend>
            {games.map((item) => (
              <label
                key={item}
                className={`game-option${game === item ? " is-selected" : ""}`}
              >
                <input
                  type="radio"
                  name="game"
                  checked={game === item}
                  onChange={() => setGame(item)}
                />
                {gameLabels[item]}
              </label>
            ))}
          </fieldset>
          <label>
            {t("teams.iconFile")}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={Boolean(iconUrl)}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <label>
            {t("teams.iconUrl")}
            <input
              type="url"
              inputMode="url"
              maxLength={500}
              placeholder="https://"
              value={iconUrl}
              disabled={Boolean(file)}
              onChange={(event) => setIconUrl(event.target.value)}
            />
            <small>{t("teams.iconHelp")}</small>
          </label>
          {storedIcon && !file && !iconUrl && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setStoredIcon(null)}
            >
              {t("teams.removeIcon")}
            </button>
          )}
          <Alert code={action.error} />
          <button className="button" disabled={action.busy || !iconReady}>
            {t(
              action.busy
                ? "common.saving"
                : rejected
                  ? "teams.resubmit"
                  : "teams.create",
            )}
          </button>
        </div>
        <aside className="create-team-preview" aria-live="polite">
          <small>{t("funnel.preview")}</small>
          {preview}
          {!storedIcon && !file && !iconUrl && (
            <p className="muted">{t("funnel.previewHint")}</p>
          )}
        </aside>
      </form>
    </Dialog>
  );
}
