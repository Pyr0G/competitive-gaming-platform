import { BadgeCheck } from "lucide-react";
import {
  accountLevel,
  type PublicGameAccount,
} from "../../../shared/game-accounts";
import { useLocale } from "../../i18n";
import { usePlayerGameAccounts } from "./api";
import { SteamPrivacyLink } from "./SteamPrivacy";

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

export function VerifiedAccountBadges({
  playerId,
  faceitNickname,
}: {
  playerId: string;
  faceitNickname: string | null;
}) {
  const { t, date } = useLocale();
  const accounts = usePlayerGameAccounts(playerId).filter(
    (account) =>
      account.provider !== "faceit" ||
      account.source === "live" ||
      !faceitNickname,
  );
  const showFaceit =
    faceitNickname &&
    !accounts.some((account) => account.provider === "faceit");
  if (!accounts.length && !showFaceit)
    return <small className="muted">{t("playerCard.noVerified")}</small>;
  return (
    <ul className="game-account-badges" aria-label={t("gameAccounts.badges")}>
      {showFaceit && (
        <li className="verified-chip">
          <BadgeCheck size={15} aria-hidden="true" />
          {t("gameAccounts.provider.faceit")} · {faceitNickname}
        </li>
      )}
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
          {account.provider === "steam" && account.source === "live" && (
            <>
              <time dateTime={account.syncedAt}>
                {t("gameAccounts.synced", {
                  date: date(account.syncedAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }),
                })}
              </time>
              <SteamPrivacyLink />
            </>
          )}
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
