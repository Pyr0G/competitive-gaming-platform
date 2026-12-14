import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, PlugZap, ShieldCheck } from "lucide-react";
import type { AdminOverviewResponse } from "../../../shared/contracts";
import { useSession } from "../../app/contexts";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import {
  EsportsIcon,
  type IconName,
  type IconTone,
} from "../../components/art/EsportsIcon";
import { DemoToggle } from "../../components/DemoToggle";
import { Alert } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { RequestError } from "../../lib/api";

export type AdminTab =
  "users" | "reports" | "posts" | "teams" | "audit" | "disputes";

const kpis: {
  key: keyof Omit<AdminOverviewResponse, "integrations">;
  label: MessageKey;
  icon: IconName;
  tone: IconTone;
  tab: AdminTab | "activeTeams";
}[] = [
  {
    key: "players",
    label: "command.players",
    icon: "teams",
    tone: "cyan",
    tab: "users",
  },
  {
    key: "openReports",
    label: "command.openReports",
    icon: "alert",
    tone: "red",
    tab: "reports",
  },
  {
    key: "pendingTeams",
    label: "command.pendingTeams",
    icon: "slots",
    tone: "amber",
    tab: "teams",
  },
  {
    key: "activeTeams",
    label: "command.activeTeams",
    icon: "crown",
    tone: "green",
    tab: "activeTeams",
  },
  {
    key: "posts",
    label: "command.posts",
    icon: "news",
    tone: "violet",
    tab: "posts",
  },
  {
    key: "banned",
    label: "command.banned",
    icon: "bolt",
    tone: "gold",
    tab: "users",
  },
];

const providerLabels = { faceit: "FACEIT", steam: "Steam", riot: "Riot ID" };

export function CommandCenter({
  revision,
  open,
}: {
  revision: number;
  open: (tab: AdminTab) => void;
}) {
  const { t, number } = useLocale();
  const navigate = useNavigate();
  const { request } = useSession();
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<AdminOverviewResponse>("/admin/overview", {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setOverview(result);
        setError("");
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(failure instanceof RequestError ? failure.code : "generic");
      });
    return () => controller.abort();
  }, [request, revision]);
  return (
    <section className="command-center" aria-label={t("command.title")}>
      <div className="command-hero">
        <ArtBackdrop variant="radar" tone="cyan" />
        <div className="command-hero-copy">
          <span className="command-eyebrow">
            <Activity size={15} aria-hidden="true" />
            {t("command.eyebrow")}
          </span>
          <h2>{t("command.title")}</h2>
          <p className="muted">{t("command.help")}</p>
        </div>
        <div className="command-hero-side">
          <div className="command-integrations">
            <span className="command-label">
              <PlugZap size={15} aria-hidden="true" />
              {t("command.integrations")}
            </span>
            <ul>
              {(overview?.integrations ?? []).map((item) => (
                <li key={item.provider} className={`is-${item.mode}`}>
                  <span className="command-dot" />
                  <strong>{providerLabels[item.provider]}</strong>
                  <small>{t(`command.mode.${item.mode}`)}</small>
                </li>
              ))}
            </ul>
          </div>
          <div className="command-demo">
            <DemoToggle />
            <small className="muted">{t("demo.help")}</small>
          </div>
        </div>
      </div>
      <Alert code={error} />
      <div className="command-kpis">
        {kpis.map((item) => (
          <button
            type="button"
            key={item.key}
            className={`command-kpi tone-${item.tone}`}
            onClick={() =>
              item.tab === "activeTeams"
                ? navigate("/admin/moderation?status=active")
                : open(item.tab)
            }
          >
            <EsportsIcon name={item.icon} tone={item.tone} size={40} />
            <span>
              <b>{overview ? number(overview[item.key]) : "–"}</b>
              <small>{t(item.label)}</small>
            </span>
          </button>
        ))}
      </div>
      <div className="command-links">
        <Link to="/admin/moderation" className="button button-secondary">
          <ShieldCheck size={16} aria-hidden="true" />
          {t("mod.open")}
        </Link>
        {overview && overview.openAlerts > 0 && (
          <span className="command-alerts">
            {t("command.openAlerts", { count: overview.openAlerts })}
          </span>
        )}
        {overview && overview.restrictedTeams > 0 && (
          <span className="command-alerts">
            {t("command.restricted", { count: overview.restrictedTeams })}
          </span>
        )}
      </div>
    </section>
  );
}
