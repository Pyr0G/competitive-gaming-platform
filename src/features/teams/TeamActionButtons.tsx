import {
  Ban,
  Eye,
  History,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import type { TeamActionTarget } from "../../../shared/moderation";
import { useLocale } from "../../i18n";
import type { DialogKind } from "../moderation/TeamDialogs";

const icons = {
  edit: Pencil,
  review: Eye,
  clearReview: Eye,
  suspend: Ban,
  restore: RotateCcw,
  alert: Send,
  history: History,
  delete: Trash2,
};

export function TeamActionButtons({
  team,
  hasCaptain,
  open,
  labels = false,
  disabled = false,
}: {
  team: TeamActionTarget;
  hasCaptain: boolean;
  open: (kind: DialogKind, team: TeamActionTarget) => void;
  labels?: boolean;
  disabled?: boolean;
}) {
  const { t } = useLocale();
  const actions: DialogKind[] = ["edit"];
  if (team.status !== "suspended")
    actions.push(team.status === "review" ? "clearReview" : "review");
  actions.push(team.status === "suspended" ? "restore" : "suspend");
  if (hasCaptain) actions.push("alert");
  actions.push("history", "delete");

  return actions.map((kind) => {
    const Icon = icons[kind];
    const label = t(`mod.action.${kind}`);
    const active = kind === "restore" || kind === "clearReview";
    return (
      <button
        key={kind}
        type="button"
        disabled={disabled}
        title={label}
        aria-label={label}
        className={kind === "delete" ? "is-danger" : active ? "is-on" : ""}
        onClick={() => open(kind, team)}
      >
        <Icon size={16} aria-hidden="true" />
        {labels && label}
      </button>
    );
  });
}
