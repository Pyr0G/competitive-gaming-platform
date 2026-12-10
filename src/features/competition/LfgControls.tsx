import { Bookmark, Sparkles } from "lucide-react";
import type { RankTier } from "../../components/art/RankBadge";
import { useLocale } from "../../i18n";
import { lfgTiers } from "./lfg";

export type LfgSort = "newest" | "match";

export function LfgControls({
  tier,
  setTier,
  sort,
  setSort,
  savedOnly,
  setSavedOnly,
  savedCount,
}: {
  tier: RankTier | "any";
  setTier: (tier: RankTier | "any") => void;
  sort: LfgSort;
  setSort: (sort: LfgSort) => void;
  savedOnly: boolean;
  setSavedOnly: (value: boolean) => void;
  savedCount: number;
}) {
  const { t } = useLocale();
  return (
    <section className="lfg-panel" aria-label={t("cmp.lfgTitle")}>
      <div className="lfg-head">
        <Sparkles size={18} aria-hidden="true" />
        <div>
          <strong>{t("cmp.lfgTitle")}</strong>
          <small className="muted">{t("cmp.lfgHelp")}</small>
        </div>
      </div>
      <label className="inline-label">
        {t("recruitment.tierLabel")}
        <select
          value={tier}
          onChange={(event) => setTier(event.target.value as RankTier | "any")}
        >
          <option value="any">{t("cmp.anyTier")}</option>
          {lfgTiers.map((item) => (
            <option key={item} value={item}>
              {t(`cmp.tier.${item}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="chip-group" role="group" aria-label={t("cmp.sortBy")}>
        {(["newest", "match"] as const).map((item) => (
          <button
            key={item}
            className={`chip${sort === item ? " is-active" : ""}`}
            aria-pressed={sort === item}
            onClick={() => setSort(item)}
          >
            {t(`cmp.sort.${item}`)}
          </button>
        ))}
      </div>
      <button
        className={`chip${savedOnly ? " is-active" : ""}`}
        aria-pressed={savedOnly}
        onClick={() => setSavedOnly(!savedOnly)}
      >
        <Bookmark size={14} aria-hidden="true" />
        {t("cmp.savedOnly", { count: savedCount })}
      </button>
    </section>
  );
}
