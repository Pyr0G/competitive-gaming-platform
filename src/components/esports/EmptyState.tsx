import type { ReactNode } from "react";
import { FrameCard } from "./primitives";

export function EmptyState({
  icon,
  title,
  help,
  action,
}: {
  icon: ReactNode;
  title: string;
  help: string;
  action?: ReactNode;
}) {
  return (
    <FrameCard className="cgp-empty-state">
      <div className="cgp-empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p className="muted">{help}</p>
      {action ? <div className="cgp-empty-action">{action}</div> : null}
    </FrameCard>
  );
}
