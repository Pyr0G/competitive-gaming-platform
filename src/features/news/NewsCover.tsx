import type { ReactNode } from "react";
import {
  ArtBackdrop,
  type BackdropTone,
  type BackdropVariant,
} from "../../components/art/ArtBackdrop";
import { EsportsIcon, type IconName } from "../../components/art/EsportsIcon";
import { TeamCrest } from "../../components/art/TeamCrest";
import { TrophyArt } from "../../components/art/TrophyArt";
import type { NewsTheme } from "../showcase/types";
import { findShowcaseTeam } from "../showcase/teams";

const themes: Record<
  NewsTheme,
  { tone: BackdropTone; backdrop: BackdropVariant; icon: IconName }
> = {
  tournament: { tone: "red", backdrop: "tactical", icon: "trophy" },
  patch: { tone: "cyan", backdrop: "hex", icon: "bolt" },
  transfer: { tone: "violet", backdrop: "radar", icon: "teams" },
  community: { tone: "green", backdrop: "hex", icon: "recruit" },
  interview: { tone: "gold", backdrop: "arena", icon: "crown" },
  guide: { tone: "cyan", backdrop: "tactical", icon: "ranking" },
};

export function newsTone(theme: NewsTheme) {
  return themes[theme].tone;
}

function Foreground({
  theme,
  teams,
  scale,
}: {
  theme: NewsTheme;
  teams: string[];
  scale: number;
}) {
  const crests = teams
    .map((id) => findShowcaseTeam(id))
    .filter((team) => team !== undefined);
  const first = crests[0];
  const second = crests[1];
  const { icon, tone } = themes[theme];
  let art: ReactNode;
  if (theme === "tournament") {
    art = (
      <>
        {first && (
          <TeamCrest name={first.name} tag={first.tag} size={86 * scale} />
        )}
        <TrophyArt size={150 * scale} />
        {second && (
          <TeamCrest name={second.name} tag={second.tag} size={86 * scale} />
        )}
      </>
    );
  } else if (theme === "transfer" || theme === "interview") {
    art = first ? (
      <TeamCrest name={first.name} tag={first.tag} size={170 * scale} />
    ) : (
      <EsportsIcon name={icon} tone={tone} size={150 * scale} plate={false} />
    );
  } else {
    art = (
      <EsportsIcon name={icon} tone={tone} size={190 * scale} plate={false} />
    );
  }
  return <div className="news-cover-art">{art}</div>;
}

export function NewsCover({
  theme,
  teams = [],
  compact = false,
}: {
  theme: NewsTheme;
  teams?: string[];
  compact?: boolean;
}) {
  const { tone, backdrop } = themes[theme];
  return (
    <div className={`news-cover${compact ? " is-compact" : ""}`}>
      <ArtBackdrop variant={backdrop} tone={tone} />
      <Foreground theme={theme} teams={teams} scale={compact ? 0.32 : 1} />
    </div>
  );
}
