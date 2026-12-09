import { createLocalStore } from "../../lib/local-store";

export const savedListingsStore = createLocalStore<string[]>(
  "cgp.savedListings",
  [],
);

export function toggleSaved(id: string) {
  savedListingsStore.update((items) =>
    items.includes(id) ? items.filter((item) => item !== id) : [...items, id],
  );
}
