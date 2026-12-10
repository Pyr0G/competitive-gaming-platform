import {
  CircleCheck,
  Clock3,
  Lock,
  ShieldAlert,
  Swords,
  Trophy,
} from "lucide-react";
import { useLocale, type MessageKey } from "../../i18n";

const statuses = {
  live: { key: "status.live", icon: Swords },
  open: { key: "status.open", icon: Trophy },
  upcoming: { key: "status.upcoming", icon: Clock3 },
  review: { key: "status.review", icon: ShieldAlert },
  finished: { key: "status.finished", icon: CircleCheck },
  closed: { key: "status.closed", icon: Lock },
} as const satisfies Record<string, { key: MessageKey; icon: unknown }>;

export type Status = keyof typeof statuses;

export function StatusBadge({ status }: { status: Status }) {
  const { t } = useLocale();
  const { key, icon: Icon } = statuses[status];
  return (
    <span className={`status-badge status-${status}`}>
      {status === "live" ? (
        <span className="status-pulse" aria-hidden="true" />
      ) : (
        <Icon size={13} aria-hidden="true" />
      )}
      {t(key)}
    </span>
  );
}
