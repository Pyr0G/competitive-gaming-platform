import { Bookmark } from "lucide-react";
import type { GamingRole } from "../../../shared/contracts";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { useLocale } from "../../i18n";
import { gameLabels } from "../showcase/format";
import type { Game } from "../showcase/types";

export function ListingCard({
  kind,
  game = "cs2",
  title,
  description,
  role,
  level,
  score,
  saved,
  onToggleSave,
}: {
  kind: "team" | "player";
  game?: Game;
  title: string;
  description: string;
  role: GamingRole;
  level: string;
  score?: number;
  saved?: boolean;
  onToggleSave?: () => void;
}) {
  const { t } = useLocale();
  return (
    <article className={`listing-card cgp-lift kind-${kind}`}>
      <header className="listing-head">
        <EsportsIcon
          name={kind === "team" ? "teams" : "recruit"}
          tone={kind === "team" ? "cyan" : "violet"}
          size={44}
        />
        <div>
          <h3 className="user-content">{title}</h3>
          <small>
            {t(`recruitment.demo.${kind}Meta`, {
              role: t(`gaming.role.${role}`),
              level,
            })}
          </small>
        </div>
        <span className="game-chip">{gameLabels[game]}</span>
        {score !== undefined && (
          <span className="match-score" title={t("cmp.matchScore")}>
            {score}%
          </span>
        )}
        {onToggleSave && (
          <button
            type="button"
            className={saved ? "icon-button is-active" : "icon-button"}
            aria-pressed={saved}
            aria-label={t(saved ? "cmp.unsave" : "cmp.save")}
            onClick={onToggleSave}
          >
            <Bookmark size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      {description && <p className="muted user-content">{description}</p>}
    </article>
  );
}
