import { useLocale } from "../../i18n";
import type { Game } from "./types";

export const gameLabels: Record<Game, string> = {
  cs2: "CS2",
  valorant: "Valorant",
};

export function useFormat() {
  const { locale, date } = useLocale();
  return {
    money: (value: number) =>
      new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "PLN",
        maximumFractionDigits: 0,
      }).format(value),
    when: (value: string) =>
      date(value, { dateStyle: "medium", timeStyle: "short" }),
    day: (value: string) => date(value, { dateStyle: "medium" }),
    signed: (value: number) =>
      new Intl.NumberFormat(locale, { signDisplay: "exceptZero" }).format(
        value,
      ),
  };
}
