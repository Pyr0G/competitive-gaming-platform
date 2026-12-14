import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { gamingRoles } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { Alert, Dialog } from "../../components/ui";
import { useLocale } from "../../i18n";
import { readRecruitDraft, saveRecruitDraft } from "../../lib/drafts";
import { gameLabels } from "../showcase/format";
import type { Game } from "../showcase/types";
import { ListingCard } from "./ListingCard";
import { useListingRankAutofill } from "../extensions/game-accounts";

export function ListingDialog({ close }: { close: () => void }) {
  const { t } = useLocale();
  const { account } = useSession();
  const navigate = useNavigate();
  const [draft] = useState(() => readRecruitDraft(account?.id));
  const [type, setType] = useState(draft?.type ?? "player");
  const [title, setTitle] = useState(draft?.title ?? "");
  const [game, setGame] = useState<Game>(draft?.game ?? "cs2");
  const [role, setRole] = useState(draft?.role ?? "entry");
  const [levels, setLevels] = useState<Partial<Record<Game, string>>>(() =>
    draft ? { [draft.game ?? "cs2"]: draft.level } : {},
  );
  const autofill = useListingRankAutofill(game);
  const level = levels[game] ?? autofill?.level ?? "6";
  const [description, setDescription] = useState(draft?.description ?? "");
  const [storageError, setStorageError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!account) {
      if (!saveRecruitDraft({ type, title, game, role, level, description })) {
        setStorageError("draft_storage");
        return;
      }
      navigate("/register?next=/recruitment");
      return;
    }
    close();
  }
  const previewRole = gamingRoles.find((item) => item === role);
  return (
    <Dialog title={t("recruitment.create")} close={close}>
      <form className="form-stack" onSubmit={submit}>
        <label>
          {t("recruitment.type")}
          <select
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            <option value="player">{t("recruitment.playerWanted")}</option>
            <option value="team">{t("recruitment.teamWanted")}</option>
          </select>
        </label>
        <fieldset className="game-picker">
          <legend>{t("recruitment.game")}</legend>
          {(["cs2", "valorant"] as const).map((item) => (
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
            {gamingRoles.map((item) => (
              <option key={item} value={item}>
                {t(`gaming.role.${item}`)}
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
            required
            value={level}
            onChange={(event) =>
              setLevels({ ...levels, [game]: event.target.value })
            }
          />
        </label>
        {levels[game] === undefined && autofill?.notice}
        <label>
          {t("recruitment.titleLabel")}
          <input
            minLength={5}
            maxLength={80}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <small>{t("recruitment.titleHelp")}</small>
        </label>
        <label>
          {t("recruitment.description")}
          <textarea
            rows={4}
            maxLength={500}
            required
            minLength={10}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        {previewRole && (
          <section aria-label={t("recruitment.livePreview")}>
            <ListingCard
              kind={type === "player" ? "team" : "player"}
              game={game}
              title={title || t("recruitment.sampleTitle")}
              description={description}
              role={previewRole}
              level={level}
            />
          </section>
        )}
        {account && (
          <p className="alert alert-success" role="status">
            {t("recruitment.previewReady")}
          </p>
        )}
        <Alert code={storageError} />
        <button
          className="button"
          type={account ? "button" : "submit"}
          onClick={account ? close : undefined}
        >
          {t(account ? "common.close" : "recruitment.create")}
        </button>
      </form>
    </Dialog>
  );
}
