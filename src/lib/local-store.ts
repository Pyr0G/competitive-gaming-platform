import { useSyncExternalStore } from "react";

export function createLocalStore<T>(key: string, fallback: T) {
  const listeners = new Set<() => void>();
  let cached = fallback;
  let raw: string | null = null;
  let loaded = false;

  function read(): T {
    let value: string | null;
    try {
      value = localStorage.getItem(key);
    } catch {
      return cached;
    }
    if (loaded && value === raw) return cached;
    loaded = true;
    raw = value;
    try {
      cached = value ? (JSON.parse(value) as T) : fallback;
    } catch {
      cached = fallback;
    }
    return cached;
  }

  function emit() {
    for (const listener of listeners) listener();
  }

  function write(next: T) {
    cached = next;
    raw = JSON.stringify(next);
    loaded = true;
    try {
      localStorage.setItem(key, raw);
    } catch {
      return emit();
    }
    emit();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  }

  return {
    get: read,
    set: write,
    update: (change: (current: T) => T) => write(change(read())),
    clear: () => {
      cached = fallback;
      raw = null;
      loaded = true;
      try {
        localStorage.removeItem(key);
      } catch {
        return emit();
      }
      emit();
    },
    use: () => useSyncExternalStore(subscribe, read),
  };
}
