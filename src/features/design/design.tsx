import {
  ArtBackdrop,
  type BackdropTone,
  type BackdropVariant,
} from "../../components/art/ArtBackdrop";
import { EsportsIcon, iconNames } from "../../components/art/EsportsIcon";
import { RankBadge, rankTiers } from "../../components/art/RankBadge";
import { StatusBadge, type Status } from "../../components/art/StatusBadge";
import { TeamCrest } from "../../components/art/TeamCrest";
import { TrophyArt, type TrophyMetal } from "../../components/art/TrophyArt";
import { useLocale, type MessageKey } from "../../i18n";

const teams = [
  "Nova Strike",
  "Crimson Wolves",
  "Iron Vanguard",
  "Polar Echo",
  "Black Mamba",
  "Neon Havoc",
  "Silent Forge",
  "Apex Rift",
  "Orbital Kings",
  "Dust Runners",
  "Pixel Reapers",
  "Gamma Ray",
];

const backdrops: { variant: BackdropVariant; tone: BackdropTone }[] = [
  { variant: "tactical", tone: "red" },
  { variant: "hex", tone: "cyan" },
  { variant: "arena", tone: "violet" },
  { variant: "radar", tone: "green" },
];

const statuses: Status[] = [
  "live",
  "open",
  "upcoming",
  "review",
  "finished",
  "closed",
];

const metals: TrophyMetal[] = ["gold", "silver", "bronze"];

const palette = [
  "--cgp-red",
  "--cgp-cyan",
  "--cgp-violet",
  "--cgp-green",
  "--cgp-amber",
  "--cgp-gold",
  "--cgp-ink-3",
  "--cgp-ink-5",
];

export function DesignPage() {
  const { t } = useLocale();
  return (
    <div className="page-container design-page">
      <header className="design-intro cgp-rise">
        <h1>{t("design.title")}</h1>
        <p className="muted">{t("design.lead")}</p>
      </header>
      <section className="design-section">
        <h2>{t("design.crests")}</h2>
        <div className="design-grid cgp-stagger">
          {teams.map((name) => (
            <figure key={name} className="design-tile">
              <TeamCrest name={name} size={72} />
              <figcaption>{name}</figcaption>
            </figure>
          ))}
        </div>
        <div className="design-row">
          {[24, 32, 48, 96, 140].map((size) => (
            <TeamCrest key={size} name="Nova Strike" size={size} />
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.icons")}</h2>
        <div className="design-row">
          {iconNames.map((name, index) => (
            <figure key={name} className="design-tile">
              <EsportsIcon
                name={name}
                size={56}
                tone={
                  (
                    ["red", "cyan", "violet", "gold", "green", "amber"] as const
                  )[index % 6]
                }
              />
              <figcaption>{name}</figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.ranks")}</h2>
        <div className="design-row">
          {rankTiers.map((tier) => (
            <figure key={tier} className="design-tile">
              <RankBadge tier={tier} size={72} />
              <figcaption>{tier}</figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.trophies")}</h2>
        <div className="design-row">
          {metals.map((metal) => (
            <TrophyArt key={metal} metal={metal} size={140} />
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.backdrops")}</h2>
        <div className="design-backdrops">
          {backdrops.map(({ variant, tone }) => (
            <div key={variant} className="design-backdrop">
              <ArtBackdrop variant={variant} tone={tone} />
              <strong>{t(`design.backdrop.${variant}` as MessageKey)}</strong>
            </div>
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.status")}</h2>
        <div className="design-row">
          {statuses.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </div>
      </section>
      <section className="design-section">
        <h2>{t("design.palette")}</h2>
        <div className="design-row">
          {palette.map((token) => (
            <figure key={token} className="design-tile">
              <span
                className="design-swatch"
                style={{ background: `var(${token})` }}
              />
              <figcaption>{token}</figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}
