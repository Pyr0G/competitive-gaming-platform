import type { ReactNode } from "react";
import { EmptyState } from "../../components/EmptyState";
import { useLocale } from "../../i18n";

export const TournamentCheckInPanel: (props: {
  tournamentId: string;
}) => ReactNode = () => null;

export const MatchLobbyPanel: (props: { matchId: string }) => ReactNode = () =>
  null;

export function AdminDisputesTab() {
  const { t } = useLocale();
  return (
    <EmptyState
      icon="alert"
      tone="amber"
      title={t("disputes.slotTitle")}
      help={t("disputes.slotHelp")}
    />
  );
}
