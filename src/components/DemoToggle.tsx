import { useLocale } from "../i18n";
import { demoModeStore, useDemoMode } from "../lib/demo-mode";

export function DemoToggle({ compact = false }: { compact?: boolean }) {
  const { t } = useLocale();
  const enabled = useDemoMode();
  return (
    <div
      className={`demo-toggle${compact ? " demo-toggle-compact" : ""}`}
      role="group"
      aria-label={t("demo.label")}
    >
      <span className="demo-toggle-label">{t("demo.label")}</span>
      <div className="demo-toggle-options">
        <button
          type="button"
          className={enabled ? "is-active" : ""}
          aria-pressed={enabled}
          onClick={() => demoModeStore.set(true)}
        >
          {t("demo.on")}
        </button>
        <button
          type="button"
          className={enabled ? "" : "is-active"}
          aria-pressed={!enabled}
          onClick={() => demoModeStore.set(false)}
        >
          {t("demo.off")}
        </button>
      </div>
    </div>
  );
}
