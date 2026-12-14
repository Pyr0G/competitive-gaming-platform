import { sanctionHours } from "../../../shared/moderation";
import { useLocale } from "../../i18n";

export function getDurationHours(form: HTMLFormElement) {
  const value = new FormData(form).get("durationHours");
  return value ? Number(value) : undefined;
}

export function SanctionDuration() {
  const { t } = useLocale();
  return (
    <label>
      {t("mod.field.duration")}
      <select name="durationHours" defaultValue="">
        <option value="">{t("mod.indefinite")}</option>
        {sanctionHours.map((hours) => (
          <option key={hours} value={hours}>
            {t(`mod.duration.${hours}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SanctionExpiry({ expiresAt }: { expiresAt: string | null }) {
  const { t, date } = useLocale();
  return (
    <small className="mod-expiry">
      {expiresAt ? (
        <time dateTime={expiresAt}>
          {t("mod.until", { date: date(expiresAt, { timeStyle: "long" }) })}
        </time>
      ) : (
        t("mod.indefinite")
      )}
    </small>
  );
}
