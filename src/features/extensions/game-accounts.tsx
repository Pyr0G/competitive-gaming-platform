import type { ReactNode } from "react";
import { EmptyState } from "../../components/EmptyState";
import { useLocale } from "../../i18n";
import type { Game } from "../showcase/types";

export function GameAccountsPanel() {
  const { t } = useLocale();
  return (
    <EmptyState
      compact
      icon="bolt"
      tone="violet"
      title={t("gameAccounts.slotTitle")}
      help={t("gameAccounts.slotHelp")}
    />
  );
}

export const VerifiedAccountBadges: (props: {
  playerId: string;
}) => ReactNode = () => null;

export const ListingRankAutofill: (props: {
  game: Game;
  onLevel: (level: string) => void;
}) => ReactNode = () => null;

export function useVerifiedListingFilter(): {
  control: ReactNode;
  accepts: (listingId: string) => boolean;
} {
  return { control: null, accepts: () => true };
}
