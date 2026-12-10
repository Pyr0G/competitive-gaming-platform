import { useEffect, useSyncExternalStore } from "react";
import { CircleCheck, X } from "lucide-react";
import { useLocale, type MessageKey } from "../i18n";

type Flash = { id: number; key: MessageKey; values?: Record<string, string> };

let current: Flash | null = null;
let counter = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function showFlash(key: MessageKey, values?: Record<string, string>) {
  current = { id: ++counter, key, values };
  emit();
}

function dismiss() {
  current = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function FlashHost() {
  const { t } = useLocale();
  const flash = useSyncExternalStore(subscribe, () => current);
  const id = flash?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(dismiss, 6000);
    return () => clearTimeout(timer);
  }, [id]);
  if (!flash) return null;
  return (
    <div className="flash" role="status" key={flash.id}>
      <CircleCheck size={20} aria-hidden="true" />
      <span>{t(flash.key, flash.values)}</span>
      <button
        className="icon-button"
        onClick={dismiss}
        aria-label={t("common.close")}
      >
        <X size={16} />
      </button>
    </div>
  );
}
