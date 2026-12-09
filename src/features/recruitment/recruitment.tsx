import { useState } from "react";
import { Plus, Search, X } from "lucide-react";
import type { RankTier } from "../../components/art/RankBadge";
import { PageBanner } from "../../components/esports/PageBanner";
import { useLocale, type MessageKey } from "../../i18n";
import { useSession } from "../../app/contexts";
import {
  applicationsStore,
  ownListingsStore,
  saveDraft,
} from "../funnel/drafts";
import { LoginPrompt } from "../funnel/LoginPrompt";
import { LfgControls, type LfgSort } from "../competition/LfgControls";
import { rankByScore } from "../competition/lfg";
import { savedListingsStore, toggleSaved } from "../competition/saved";
import { gameLabels, showcaseListings, useCopy, type Game } from "../showcase";
import { ListingCard, type ListingView } from "./ListingCard";
import { ListingDialog, listingRoles } from "./ListingDialog";

type Kind = "all" | "team" | "player";

const kinds: { value: Kind; key: MessageKey }[] = [
  { value: "all", key: "recruitment.allKinds" },
  { value: "team", key: "recruitment.kindTeam" },
  { value: "player", key: "recruitment.kindPlayer" },
];

export function RecruitmentPage() {
  const { t } = useLocale();
  const copy = useCopy();
  const { account } = useSession();
  const own = ownListingsStore.use();
  const applications = applicationsStore.use();
  const [kind, setKind] = useState<Kind>("all");
  const [game, setGame] = useState<Game | "all">("all");
  const [role, setRole] = useState("");
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState<RankTier | "any">("any");
  const [sort, setSort] = useState<LfgSort>("newest");
  const [savedOnly, setSavedOnly] = useState(false);
  const saved = savedListingsStore.use();
  const [createOpen, setCreateOpen] = useState(false);
  const [prompt, setPrompt] = useState(false);
  const listings: ListingView[] = [
    ...own.map((item) => ({
      id: item.id,
      kind: item.kind,
      game: item.game,
      role: item.role,
      author: t("recruitment.yours"),
      title: item.title,
      text: item.text,
      tags: item.tags,
      own: true,
    })),
    ...showcaseListings,
  ];
  const needle = query.trim().toLowerCase();
  const visible = listings.filter(
    (item) =>
      (kind === "all" || item.kind === kind) &&
      (game === "all" || item.game === game) &&
      (!role || item.role === role) &&
      (!savedOnly || saved.includes(item.id)) &&
      (!needle ||
        `${item.author} ${copy(item.title)} ${copy(item.text)} ${item.tags.join(" ")}`
          .toLowerCase()
          .includes(needle)),
  );
  const scores = new Map(
    rankByScore(visible, {
      game: game === "all" ? "any" : game,
      role,
      tier,
      kind: kind === "all" ? "any" : kind,
    }).map((entry) => [entry.candidate.id, entry.score]),
  );
  const shown =
    sort === "match"
      ? [...visible].sort(
          (a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0),
        )
      : visible;
  function apply(listing: ListingView) {
    if (!account) {
      saveDraft("application", { listingId: listing.id });
      setPrompt(true);
      return;
    }
    applicationsStore.update((items) => [...items, listing.id]);
  }
  return (
    <div className="page-container section-page">
      <PageBanner
        eyebrow={t("nav.recruitment")}
        title={t("recruitment.title")}
        description={t("recruitment.help")}
        icon="recruit"
        tone="cyan"
        backdrop="radar"
        stats={[
          {
            label: t("recruitment.statTeams"),
            value: String(listings.filter((i) => i.kind === "team").length),
          },
          {
            label: t("recruitment.statPlayers"),
            value: String(listings.filter((i) => i.kind === "player").length),
          },
        ]}
        actions={
          <button className="button" onClick={() => setCreateOpen(true)}>
            <Plus size={17} />
            {t("recruitment.create")}
          </button>
        }
      />
      <div
        className="filter-strip"
        role="group"
        aria-label={t("recruitment.filters")}
      >
        <div className="input-with-icon team-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={t("recruitment.search")}
            aria-label={t("recruitment.search")}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              className="icon-button"
              aria-label={t("search.clear")}
              onClick={() => setQuery("")}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="chip-group">
          {kinds.map((item) => (
            <button
              key={item.value}
              className={`chip${kind === item.value ? " is-active" : ""}`}
              aria-pressed={kind === item.value}
              onClick={() => setKind(item.value)}
            >
              {t(item.key)}
            </button>
          ))}
        </div>
        <div className="chip-group">
          {(["all", "cs2", "valorant"] as const).map((item) => (
            <button
              key={item}
              className={`chip${game === item ? " is-active" : ""}`}
              aria-pressed={game === item}
              onClick={() => setGame(item)}
            >
              {item === "all" ? t("filters.all") : gameLabels[item]}
            </button>
          ))}
        </div>
        <select
          value={role}
          aria-label={t("recruitment.role")}
          onChange={(event) => setRole(event.target.value)}
        >
          <option value="">{t("recruitment.anyRole")}</option>
          {listingRoles.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>
      <LfgControls
        tier={tier}
        setTier={setTier}
        sort={sort}
        setSort={setSort}
        savedOnly={savedOnly}
        setSavedOnly={setSavedOnly}
        savedCount={saved.length}
      />
      {shown.length > 0 ? (
        <div className="card-grid cgp-stagger">
          {shown.map((item) => (
            <ListingCard
              key={item.id}
              listing={item}
              score={sort === "match" ? scores.get(item.id) : undefined}
              saved={saved.includes(item.id)}
              toggleSave={toggleSaved}
              applied={applications.includes(item.id)}
              apply={apply}
            />
          ))}
        </div>
      ) : (
        <section className="panel">
          <h3>{t("recruitment.noMatches")}</h3>
          <p className="muted">{t("recruitment.noMatchesHelp")}</p>
        </section>
      )}
      {createOpen && <ListingDialog close={() => setCreateOpen(false)} />}
      {prompt && (
        <LoginPrompt
          subject={t("recruitment.applySubject")}
          close={() => setPrompt(false)}
        />
      )}
    </div>
  );
}
