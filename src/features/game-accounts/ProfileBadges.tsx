import { BadgeCheck } from "lucide-react";
import {
  accountLevel,
  type PublicGameAccount,
} from "../../../shared/game-accounts";
import { useLocale } from "../../i18n";
import { usePlayerGameAccounts } from "./api";

function Metric({ account }: { account: PublicGameAccount }) {
  const { t, number } = useLocale();
  if (account.elo != null)
    return <>{t("gameAccounts.badgeElo", { elo: number(account.elo) })}</>;
  if (account.rankLabel) return <>{account.rankLabel}</>;
  const level = accountLevel(account);
  if (level != null)
    return <>{t("gameAccounts.badgeLevel", { level: number(level) })}</>;
  if (account.playHours != null)
    return (
      <>{t("gameAccounts.badgeHours", { hours: number(account.playHours) })}</>
    );
  return null;
}

export function VerifiedAccountBadges({ playerId }: { playerId: string }) {
  const { t } = useLocale();
  const accounts = usePlayerGameAccounts(playerId);
  if (!accounts.length) return null;
  return (
    <ul className="game-account-badges" aria-label={t("gameAccounts.badges")}>
      {accounts.map((account) => (
        <li
          key={account.provider}
          className={`game-account-badge is-${account.provider}`}
        >
          <BadgeCheck size={15} aria-hidden="true" />
          <span className="game-account-badge-provider">
            {t(`gameAccounts.provider.${account.provider}`)}
          </span>
          <span>{account.displayName}</span>
          <span className="game-account-badge-metric">
            <Metric account={account} />
          </span>
          {account.source === "sandbox" && (
            <span className="game-account-badge-sandbox">
              {t("gameAccounts.badgeSandbox")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
