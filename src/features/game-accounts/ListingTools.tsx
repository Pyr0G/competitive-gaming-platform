import { useState, type ReactNode } from "react";
import { BadgeCheck } from "lucide-react";
import { accountLevel } from "../../../shared/game-accounts";
import { useLocale } from "../../i18n";
import type { Game } from "../showcase/types";
import { sampleVerifiedListings, useOwnGameAccounts } from "./api";

export function useListingRankAutofill(game: Game) {
  const { t, number } = useLocale();
  const { data } = useOwnGameAccounts();
  const source = data?.accounts.find(
    (account) =>
      account.game === game &&
      account.verification === "verified" &&
      account.source === data.modes[account.provider] &&
      accountLevel(account) != null,
  );
  const level = source ? accountLevel(source) : null;
  if (!source || level == null) return null;
  const sandbox = source.source === "sandbox";
  return {
    level: String(level),
    notice: (
      <p className="listing-autofill" role="status">
        {!sandbox && <BadgeCheck size={15} aria-hidden="true" />}
        {t(sandbox ? "gameAccounts.autofillSandbox" : "gameAccounts.autofill", {
          level: number(level),
          provider: t(`gameAccounts.provider.${source.provider}`),
        })}
      </p>
    ),
  };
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
