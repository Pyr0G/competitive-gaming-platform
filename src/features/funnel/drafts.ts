import { createLocalStore } from "../../lib/local-store";
import type { Game, ShowcaseListing } from "../showcase";

export type TeamDraft = {
  name: string;
  tag: string;
  game: Game;
  error?: string;
};

export type ListingDraft = {
  kind: "team" | "player";
  game: Game;
  role: string;
  level: number;
  title: string;
  text: string;
};

export type ApplicationDraft = {
  listingId: string;
};

export type Drafts = {
  team?: TeamDraft;
  listing?: ListingDraft;
  application?: ApplicationDraft;
};

export const draftStore = createLocalStore<Drafts>("cgp.drafts", {});

export function saveDraft<K extends keyof Drafts>(key: K, value: Drafts[K]) {
  draftStore.update((current) => ({ ...current, [key]: value }));
}

export function clearDraft(key: keyof Drafts) {
  draftStore.update((current) => {
    const next = { ...current };
    delete next[key];
    return next;
  });
}

export type OwnListing = Pick<
  ShowcaseListing,
  "kind" | "game" | "role" | "title" | "text" | "tags"
> & { id: string; level: number; createdAt: string };

export const ownListingsStore = createLocalStore<OwnListing[]>(
  "cgp.listings",
  [],
);

export const applicationsStore = createLocalStore<string[]>(
  "cgp.applications",
  [],
);

export const teamGamesStore = createLocalStore<Record<string, Game>>(
  "cgp.teamGames",
  {},
);
