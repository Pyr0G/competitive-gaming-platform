import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search, Shield, UserRoundSearch, X } from "lucide-react";
import { gamingRoles } from "../../../shared/contracts";
import { useLocale, type MessageKey } from "../../i18n";
import { useSession } from "../../app/contexts";
import { clearRecruitDraft, readRecruitDraft } from "../../lib/drafts";
import { PageBanner } from "../../components/esports/PageBanner";
import { ListingCard } from "./ListingCard";
import { ListingDialog } from "./ListingDialog";

type Kind = "all" | "team" | "player";

const kinds: { value: Kind; key: MessageKey }[] = [
  { value: "all", key: "recruitment.allKinds" },
  { value: "team", key: "recruitment.kindTeam" },
  { value: "player", key: "recruitment.kindPlayer" },
];

const demoListings = [
  {
    id: "nvg",
    type: "team",
    role: "support",
    minLevel: 7,
    maxLevel: 10,
    availability: "evenings",
  },
  {
    id: "freeAgent",
    type: "player",
    role: "awp",
    minLevel: 8,
    maxLevel: 8,
    availability: "weekends",
  },
  {
    id: "northline",
    type: "team",
    role: "entry",
    minLevel: 6,
    maxLevel: 8,
    availability: null,
  },
] as const;

function levelLabel(min: number, max: number) {
  if (min === max) return String(min);
  return max === 10 ? `${min}+` : `${min}–${max}`;
}

export function RecruitmentPage() {
  const { t, number } = useLocale();
  const { account } = useSession();
  const [kind, setKind] = useState<Kind>("all");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [level, setLevel] = useState("");
  const [availability, setAvailability] = useState("");
  const [previewOpen, setPreviewOpen] = useState(() =>
    Boolean(account && readRecruitDraft(account.id)),
  );
  const needle = query.trim().toLowerCase();
  const hasFilters = Boolean(
    needle || kind !== "all" || role || level || availability,
  );
  const [minLevel, maxLevel] = level.split("-").map(Number);
  const showDemo = Boolean(account?.isAdmin);
  const listings = showDemo
    ? demoListings.filter(
        (listing) =>
          (kind === "all" || listing.type === kind) &&
          (!needle ||
            [
              t(`recruitment.demo.${listing.id}.title`),
              t(`recruitment.demo.${listing.id}.body`),
              t(`gaming.role.${listing.role}`),
            ].some((value) => value.toLowerCase().includes(needle))) &&
          (!role || listing.role === role) &&
          (!level ||
            (listing.minLevel <= maxLevel && minLevel <= listing.maxLevel)) &&
          (!availability || listing.availability === availability),
      )
    : [];
  return (
    <div className="page-container section-page">
      <PageBanner
        eyebrow={t("nav.recruitment")}
        title={t("recruitment.title")}
        description={t("recruitment.help")}
        icon="recruit"
        tone="cyan"
        backdrop="radar"
        stats={
          showDemo
            ? (["team", "player"] as const).map((type) => ({
                label: t(
                  type === "team"
                    ? "recruitment.statTeams"
                    : "recruitment.statPlayers",
                ),
                value: number(
                  demoListings.filter((item) => item.type === type).length,
                ),
              }))
            : []
        }
        actions={
          <div className="section-toolbar button-row">
            {showDemo && (
              <Link to="/admin" className="button button-secondary">
                <Shield size={16} />
                {t("admin.openPanel")}
              </Link>
            )}
            <button className="button" onClick={() => setPreviewOpen(true)}>
              <Plus size={17} />
              {t("recruitment.create")}
            </button>
          </div>
        }
      />
      <section className="panel recruitment-board">
        {showDemo && (
          <div className="demo-banner">
            <div>
              <strong>{t("recruitment.demoBadge")}</strong>
              <p className="muted">{t("admin.demoSeedHelp")}</p>
            </div>
          </div>
        )}
        {account && (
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
            <label>
              {t("recruitment.role")}
              <select
                value={role}
                onChange={(event) => setRole(event.target.value)}
              >
                <option value="">{t("recruitment.anyRole")}</option>
                {gamingRoles.map((item) => (
                  <option key={item} value={item}>
                    {t(`gaming.role.${item}`)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("recruitment.level")}
              <select
                value={level}
                onChange={(event) => setLevel(event.target.value)}
              >
                <option value="">{t("recruitment.anyLevel")}</option>
                <option value="1-4">1–4</option>
                <option value="5-7">5–7</option>
                <option value="8-10">8–10</option>
              </select>
            </label>
            <label>
              {t("recruitment.availability")}
              <select
                value={availability}
                onChange={(event) => setAvailability(event.target.value)}
              >
                <option value="">{t("recruitment.anyTime")}</option>
                <option value="daytime">{t("gaming.time.daytime")}</option>
                <option value="evenings">{t("gaming.time.evenings")}</option>
                <option value="nights">{t("gaming.time.nights")}</option>
                <option value="weekends">{t("gaming.time.weekends")}</option>
              </select>
            </label>
          </div>
        )}
        {listings.length ? (
          <div className="card-grid cgp-stagger">
            {listings.map((listing) => (
              <ListingCard
                key={listing.id}
                kind={listing.type}
                title={t(`recruitment.demo.${listing.id}.title`)}
                description={t(`recruitment.demo.${listing.id}.body`)}
                role={listing.role}
                level={levelLabel(listing.minLevel, listing.maxLevel)}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state compact">
            <UserRoundSearch size={28} />
            <h3>
              {t(
                !account
                  ? "recruitment.loginRequired"
                  : hasFilters
                    ? "recruitment.noMatches"
                    : "recruitment.empty",
              )}
            </h3>
            <p>
              {t(
                !account
                  ? "recruitment.loginRequiredHelp"
                  : hasFilters
                    ? "recruitment.noMatchesHelp"
                    : "recruitment.emptyHelp",
              )}
            </p>
            <button className="button" onClick={() => setPreviewOpen(true)}>
              <Plus size={17} />
              {t("recruitment.create")}
            </button>
          </div>
        )}
      </section>
      {previewOpen && (
        <ListingDialog
          close={() => {
            clearRecruitDraft(account?.id);
            setPreviewOpen(false);
          }}
        />
      )}
    </div>
  );
}
