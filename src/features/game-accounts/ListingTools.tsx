import { useEffect, useRef, useState, type ReactNode } from "react";
import { BadgeCheck } from "lucide-react";
import { accountLevel } from "../../../shared/game-accounts";
import { useLocale } from "../../i18n";
import type { Game } from "../showcase/types";
import { sampleVerifiedListings, useOwnGameAccounts } from "./api";

export function ListingRankAutofill({
  game,
  onLevel,
}: {
  game: Game;
  onLevel: (level: string) => void;
}) {
  const { t, number } = useLocale();
  const { data } = useOwnGameAccounts();
  const applied = useRef("");
  const source = data?.accounts.find(
    (account) =>
      account.game === game &&
      account.verification === "verified" &&
      accountLevel(account) != null,
  );
  const level = source ? accountLevel(source) : null;
  useEffect(() => {
    if (!source || level == null) return;
    const key = `${source.provider}:${game}:${level}`;
    if (applied.current === key) return;
    applied.current = key;
    onLevel(String(level));
  }, [source, game, level, onLevel]);
  if (!source || level == null) return null;
  return (
    <p className="listing-autofill" role="status">
      <BadgeCheck size={15} aria-hidden="true" />
      {t("gameAccounts.autofill", {
        level: number(level),
        provider: t(`gameAccounts.provider.${source.provider}`),
      })}
    </p>
  );
}

export function useVerifiedListingFilter(): {
  control: ReactNode;
  accepts: (listingId: string) => boolean;
} {
  const { t } = useLocale();
  const [only, setOnly] = useState(false);
  return {
    control: (
      <label className="verified-filter">
        <input
          type="checkbox"
          checked={only}
          onChange={(event) => setOnly(event.target.checked)}
        />
        <BadgeCheck size={15} aria-hidden="true" />
        {t("gameAccounts.verifiedOnly")}
      </label>
    ),
    accepts: (listingId) => !only || sampleVerifiedListings.has(listingId),
  };
}
