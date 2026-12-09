import { useState } from "react";
import { PageBanner } from "../../components/esports/PageBanner";
import { Alert } from "../../components/ui";
import { useLocale, type MessageKey } from "../../i18n";
import { BansTab, LogTab } from "./AuditTabs";
import { TeamsTab } from "./TeamsTab";

const tabs = [
  { value: "teams", key: "mod.tab.teams" },
  { value: "log", key: "mod.tab.log" },
  { value: "bans", key: "mod.tab.bans" },
] as const satisfies readonly { value: string; key: MessageKey }[];

type Tab = (typeof tabs)[number]["value"];

export function ModerationPage() {
  const { t } = useLocale();
  const [tab, setTab] = useState<Tab>("teams");
  const [notice, setNotice] = useState<MessageKey | "">("");
  return (
    <div className="page-container section-page moderation-page">
      <PageBanner
        eyebrow={t("mod.label")}
        title={t("mod.title")}
        description={t("mod.help")}
        icon="alert"
        tone="red"
        backdrop="radar"
      />
      <div className="tabs admin-tabs" role="group">
        {tabs.map((item) => (
          <button
            key={item.value}
            className={tab === item.value ? "active" : ""}
            aria-pressed={tab === item.value}
            onClick={() => {
              setNotice("");
              setTab(item.value);
            }}
          >
            {t(item.key)}
          </button>
        ))}
      </div>
      <Alert code={notice} success />
      <section className="panel admin-panel">
        {tab === "teams" && <TeamsTab notify={setNotice} />}
        {tab === "log" && <LogTab />}
        {tab === "bans" && <BansTab />}
      </section>
    </div>
  );
}
