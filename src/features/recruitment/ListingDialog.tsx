import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../../app/contexts";
import { showFlash } from "../../components/Flash";
import { Dialog } from "../../components/ui";
import { useLocale } from "../../i18n";
import {
  draftStore,
  ownListingsStore,
  saveDraft,
  clearDraft,
  type ListingDraft,
} from "../funnel/drafts";
import { LoginPrompt } from "../funnel/LoginPrompt";
import { gameLabels, type Game } from "../showcase";
import { ListingCard } from "./ListingCard";

const games: Game[] = ["cs2", "valorant"];

export const listingRoles = [
  "IGL",
  "Entry",
  "AWP",
  "Support",
  "Lurker",
  "Duelist",
  "Controller",
  "Initiator",
  "Sentinel",
];

export function ListingDialog({ close }: { close: () => void }) {
  const { t } = useLocale();
  const { account } = useSession();
  const navigate = useNavigate();
  const initial = draftStore.get().listing;
  const [kind, setKind] = useState<ListingDraft["kind"]>(
    initial?.kind ?? "team",
  );
  const [game, setGame] = useState<Game>(initial?.game ?? "cs2");
  const [role, setRole] = useState(initial?.role ?? "IGL");
  const [level, setLevel] = useState(initial?.level ?? 6);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [text, setText] = useState(initial?.text ?? "");
  const [prompt, setPrompt] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault();
    const draft: ListingDraft = { kind, game, role, level, title, text };
    if (!account) {
      saveDraft("listing", draft);
      setPrompt(true);
      return;
    }
    ownListingsStore.update((items) => [
      {
        id: `own-${crypto.randomUUID()}`,
        kind,
        game,
        role,
        level,
        title: { en: title, pl: title },
        text: { en: text, pl: text },
        tags: [role],
        createdAt: new Date().toISOString(),
      },
      ...items,
    ]);
    clearDraft("listing");
    showFlash("funnel.listingPublished");
    close();
    navigate("/recruitment");
  }
  const sample = t("recruitment.sampleTitle");
  const preview = (
    <ListingCard
      applied={false}
      apply={() => undefined}
      listing={{
        id: "preview",
        kind,
        game,
        role,
        author: t("recruitment.yours"),
        title: { en: title || sample, pl: title || sample },
        text: { en: text, pl: text },
        tags: [role],
        own: true,
      }}
    />
  );
  return (
    <>
      <Dialog
        title={t("recruitment.create")}
        close={close}
        className="create-team"
      >
        <form className="create-team-grid" onSubmit={submit}>
          <div className="form-stack">
            <label>
              {t("recruitment.type")}
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.target.value as ListingDraft["kind"])
                }
              >
                <option value="team">{t("recruitment.playerWanted")}</option>
                <option value="player">{t("recruitment.teamWanted")}</option>
              </select>
            </label>
            <fieldset className="game-picker">
              <legend>{t("recruitment.game")}</legend>
              {games.map((item) => (
                <label
                  key={item}
                  className={`game-option${game === item ? " is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="listing-game"
                    checked={game === item}
                    onChange={() => setGame(item)}
                  />
                  {gameLabels[item]}
                </label>
              ))}
            </fieldset>
            <label>
              {t("recruitment.role")}
              <select
                value={role}
                onChange={(event) => setRole(event.target.value)}
              >
                {listingRoles.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("recruitment.level")}
              <input
                type="number"
                min={1}
                max={10}
                value={level}
                onChange={(event) => setLevel(Number(event.target.value))}
                required
              />
            </label>
            <label>
              {t("recruitment.titleLabel")}
              <input
                required
                minLength={5}
                maxLength={80}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
              <small className="muted">{t("recruitment.titleHelp")}</small>
            </label>
            <label>
              {t("recruitment.description")}
              <textarea
                rows={4}
                required
                minLength={10}
                maxLength={500}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <button className="button">{t("recruitment.publish")}</button>
          </div>
          <aside className="create-team-preview listing-preview">
            <span className="preview-switcher-title">
              {t("recruitment.livePreview")}
            </span>
            {preview}
          </aside>
        </form>
      </Dialog>
      {prompt && (
        <LoginPrompt
          subject={t("recruitment.listingSubject")}
          close={() => setPrompt(false)}
        />
      )}
    </>
  );
}
