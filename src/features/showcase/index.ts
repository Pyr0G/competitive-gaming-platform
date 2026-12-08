import { useLocale } from "../../i18n";
import type { Copy } from "./types";

export * from "./types";
export * from "./teams";
export * from "./tournaments";
export * from "./format";
export { showcaseNews } from "./news";
export { showcaseListings } from "./recruitment";

export function useCopy() {
  const { language } = useLocale();
  return (copy: Copy) => copy[language];
}
