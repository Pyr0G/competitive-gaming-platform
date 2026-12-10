import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Shield, UserRoundSearch } from "lucide-react";
import { gamingRoles } from "../../../shared/contracts";
import { useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import {
  clearRecruitDraft,
  readRecruitDraft,
  saveRecruitDraft,
} from "../../lib/drafts";
import { Alert, Dialog, PageHeading } from "../../components/ui";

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
  const { t } = useLocale();
  const { account } = useSession();
  const [role, setRole] = useState("");
  const [level, setLevel] = useState("");
  const [availability, setAvailability] = useState("");
  const [previewOpen, setPreviewOpen] = useState(() =>
    Boolean(account && readRecruitDraft(account.id)),
  );
  const hasFilters = Boolean(role || level || availability);
  const [minLevel, maxLevel] = level.split("-").map(Number);
  const showDemo = Boolean(account?.isAdmin);
  const listings = showDemo
    ? demoListings.filter(
        (listing) =>
          (!role || listing.role === role) &&
          (!level ||
            (listing.minLevel <= maxLevel && minLevel <= listing.maxLevel)) &&
          (!availability || listing.availability === availability),
      )
    : [];
  return (
    <div className="page-container section-page">
      <PageHeading eyebrow="nav.recruitment" title="recruitment.title" />
      <div className="section-toolbar">
        <p className="muted">{t("recruitment.help")}</p>
        <div className="button-row">
          {account?.isAdmin && (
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
      </div>
      <section className="panel recruitment-board">
        {showDemo && (
          <div className="demo-banner">
            <div>
              <strong>{t("recruitment.demoBadge")}</strong>
              <p className="muted">{t("admin.demoSeedHelp")}</p>
            </div>
          </div>
        )}
        {account ? (
          <div
            className="filter-bar"
            role="group"
            aria-label={t("recruitment.filters")}
          >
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
        ) : null}
        {listings.length ? (
          <div className="recruit-grid">
            {listings.map((listing) => (
              <article className="recruit-card" key={listing.id}>
                <div className="recruit-card-top">
                  <span className="recruit-pill">LFG</span>
                  <small>
                    {t(`recruitment.demo.${listing.type}Meta`, {
                      role: t(`gaming.role.${listing.role}`),
                      level: levelLabel(listing.minLevel, listing.maxLevel),
                    })}
                  </small>
                </div>
                <h3>{t(`recruitment.demo.${listing.id}.title`)}</h3>
                <p>{t(`recruitment.demo.${listing.id}.body`)}</p>
              </article>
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
        <RecruitDialog
          close={() => {
            clearRecruitDraft(account?.id);
            setPreviewOpen(false);
          }}
        />
      )}
    </div>
  );
}

function RecruitDialog({ close }: { close: () => void }) {
  const { t } = useLocale();
  const { account } = useSession();
  const navigate = useNavigate();
  const draft = readRecruitDraft(account?.id);
  const [type, setType] = useState(draft?.type ?? "player");
  const [role, setRole] = useState(draft?.role ?? "entry");
  const [level, setLevel] = useState(draft?.level ?? "6");
  const [description, setDescription] = useState(draft?.description ?? "");
  const [storageError, setStorageError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!account) {
      if (!saveRecruitDraft({ type, role, level, description })) {
        setStorageError("draft_storage");
        return;
      }
      navigate("/register?next=/recruitment");
      return;
    }
    close();
  }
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
            onChange={(event) => setLevel(event.target.value)}
          />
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
