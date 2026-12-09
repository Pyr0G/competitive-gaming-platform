import { Bookmark, Check, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { EsportsIcon } from "../../components/art/EsportsIcon";
import { RankBadge, type RankTier } from "../../components/art/RankBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { useLocale } from "../../i18n";
import {
  findShowcaseTeam,
  gameLabels,
  useCopy,
  type Copy,
  type Game,
} from "../showcase";

export type ListingView = {
  id: string;
  kind: "team" | "player";
  game: Game;
  role: string;
  tier?: RankTier;
  elo?: number;
  author: string;
  teamId?: string | null;
  title: Copy;
  text: Copy;
  tags: string[];
  availability?: Copy;
  postedHoursAgo?: number;
  own?: boolean;
};

export function ListingCard({
  listing,
  applied,
  apply,
  score,
  saved,
  toggleSave,
}: {
  listing: ListingView;
  applied: boolean;
  apply: (listing: ListingView) => void;
  score?: number;
  saved?: boolean;
  toggleSave?: (id: string) => void;
}) {
  const { t } = useLocale();
  const copy = useCopy();
  const team = listing.teamId ? findShowcaseTeam(listing.teamId) : undefined;
  return (
    <article
      className={`listing-card cgp-lift kind-${listing.kind}${
        listing.own ? " is-own" : ""
      }`}
    >
      <header className="listing-head">
        {team ? (
          <TeamCrest name={team.name} tag={team.tag} size={52} />
        ) : listing.tier ? (
          <RankBadge tier={listing.tier} size={52} />
        ) : (
          <EsportsIcon name="recruit" tone="cyan" size={52} />
        )}
        <div>
          <strong>
            {team ? (
              <Link to={`/teams/${team.id}`}>{listing.author}</Link>
            ) : (
              listing.author
            )}
          </strong>
          <small>
            {t(
              listing.kind === "team"
                ? "recruitment.kindTeam"
                : "recruitment.kindPlayer",
            )}
          </small>
        </div>
        <span className="game-chip">{gameLabels[listing.game]}</span>
        {score !== undefined && (
          <span className="match-score" title={t("cmp.matchScore")}>
            {score}%
          </span>
        )}
        {!listing.own && toggleSave && (
          <button
            className={`icon-button`}
            aria-pressed={saved}
            aria-label={t(saved ? "cmp.unsave" : "cmp.save")}
            onClick={() => toggleSave(listing.id)}
          >
            <Bookmark size={16} />
          </button>
        )}
      </header>
      <h3>{copy(listing.title)}</h3>
      <p className="muted">{copy(listing.text)}</p>
      <ul className="listing-tags">
        <li className="is-role">{listing.role}</li>
        {listing.elo && <li>{listing.elo} ELO</li>}
        {listing.tags
          .filter((tag) => tag !== listing.role)
          .map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
      </ul>
      <footer className="listing-foot">
        <small className="muted">
          {listing.own
            ? t("recruitment.yours")
            : [
                listing.availability && copy(listing.availability),
                listing.postedHoursAgo !== undefined &&
                  t("recruitment.posted", { hours: listing.postedHoursAgo }),
              ]
                .filter(Boolean)
                .join(" · ")}
        </small>
        {!listing.own && (
          <button
            className={`button button-small${applied ? " button-secondary" : ""}`}
            disabled={applied}
            onClick={() => apply(listing)}
          >
            {applied ? <Check size={15} /> : <Send size={15} />}
            {applied
              ? t("recruitment.applied")
              : t(
                  listing.kind === "team"
                    ? "recruitment.apply"
                    : "recruitment.contact",
                )}
          </button>
        )}
      </footer>
    </article>
  );
}
