import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { TeamSummary } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { TeamCrest, crestTag } from "../../components/art/TeamCrest";
import { showFlash } from "../../components/Flash";
import { Alert, Dialog, useAction } from "../../components/ui";
import { useLocale } from "../../i18n";
import { json } from "../../lib/api";
import {
  clearDraft,
  draftStore,
  saveDraft,
  teamGamesStore,
} from "../funnel/drafts";
import { LoginPrompt } from "../funnel/LoginPrompt";
import { gameLabels, type Game } from "../showcase";

const games: Game[] = ["cs2", "valorant"];

export function CreateTeamDialog({ close }: { close: () => void }) {
  const { t } = useLocale();
  const { account, request } = useSession();
  const navigate = useNavigate();
  const initial = draftStore.get().team;
  const [name, setName] = useState(initial?.name ?? "");
  const [tag, setTag] = useState(initial?.tag ?? "");
  const [tagTouched, setTagTouched] = useState(Boolean(initial?.tag));
  const [game, setGame] = useState<Game>(initial?.game ?? "cs2");
  const [prompt, setPrompt] = useState(false);
  const action = useAction();
  const [draftError, setDraftError] = useState(initial?.error ?? "");
  function changeName(value: string) {
    setName(value);
    setDraftError("");
    if (!tagTouched) setTag(crestTag(value).slice(0, 5));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!account) {
      saveDraft("team", { name, tag, game });
      setPrompt(true);
      return;
    }
    void action.run(async () => {
      const result = await request<{ team: TeamSummary }>(
        "/teams",
        json("POST", { name, tag }),
      );
      teamGamesStore.update((games) => ({
        ...games,
        [result.team.id]: game,
      }));
      clearDraft("team");
      showFlash("funnel.teamCreated", { name });
      close();
      navigate(`/teams/${result.team.id}`);
    });
  }
  const preview = (
    <div className="crest-preview">
      <TeamCrest name={name || t("funnel.sampleName")} tag={tag} size={120} />
      <strong>{name || t("funnel.sampleName")}</strong>
      <span className="game-chip">{gameLabels[game]}</span>
    </div>
  );
  return (
    <>
      <Dialog title={t("teams.create")} close={close} className="create-team">
        <form className="create-team-grid" onSubmit={submit}>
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
            <Alert code={draftError || action.error} />
            <button className="button" disabled={action.busy}>
              {t(action.busy ? "common.saving" : "funnel.saveCreate")}
            </button>
          </div>
          <aside className="create-team-preview" aria-live="polite">
            <small>{t("funnel.preview")}</small>
            {preview}
            <p className="muted">{t("funnel.previewHint")}</p>
          </aside>
        </form>
      </Dialog>
      {prompt && (
        <LoginPrompt
          subject={t("funnel.teamSubject", { name })}
          preview={preview}
          close={() => setPrompt(false)}
        />
      )}
    </>
  );
}
