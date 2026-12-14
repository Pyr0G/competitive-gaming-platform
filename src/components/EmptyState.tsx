import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { EsportsIcon, type IconName, type IconTone } from "./art/EsportsIcon";

export type EmptyAction = { to: string; label: string; primary?: boolean };

export function EmptyState({
  icon,
  tone = "cyan",
  title,
  help,
  actions = [],
  children,
  compact = false,
}: {
  icon: IconName;
  tone?: IconTone;
  title: string;
  help: string;
  actions?: EmptyAction[];
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`pro-empty${compact ? " pro-empty-compact" : ""}`}>
      <EsportsIcon name={icon} tone={tone} size={compact ? 40 : 56} />
      <div className="pro-empty-copy">
        <strong>{title}</strong>
        <p className="muted">{help}</p>
      </div>
      {(actions.length > 0 || children) && (
        <div className="pro-empty-actions">
          {actions.map((action) => (
            <Link
              key={action.to + action.label}
              to={action.to}
              className={`button button-small${action.primary ? "" : " button-secondary"}`}
            >
              {action.label}
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          ))}
          {children}
        </div>
      )}
    </div>
  );
}
