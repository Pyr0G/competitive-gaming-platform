import { createLocalStore } from "./local-store";

const configured = import.meta.env.VITE_DEFAULT_DEMO_MODE;

export const demoModeDefault = configured
  ? configured === "true"
  : import.meta.env.DEV;

export const demoModeStore = createLocalStore<boolean>(
  "cgp.demo.enabled",
  demoModeDefault,
);

export function useDemoMode() {
  return demoModeStore.use() === true;
}
