import { Link } from "react-router-dom";
import { useLocale } from "../../i18n";

export function SteamPrivacyLink() {
  const { t } = useLocale();
  return (
    <Link className="text-link" to="/privacy#steam">
      {t("privacy.steam.title")}
    </Link>
  );
}

export function SteamStorage({ countries }: { countries: string[] }) {
  const { t, locale } = useLocale();
  if (!countries.length) return <p>{t("privacy.steam.unconfirmed")}</p>;
  const names = new Intl.DisplayNames(locale, { type: "region" });
  return (
    <p>
      <strong>{t("privacy.steam.storage")}</strong>
      <br />
      {new Intl.ListFormat(locale).format(
        countries.map((code) => names.of(code) ?? code),
      )}
    </p>
  );
}
