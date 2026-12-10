import type { ShowcaseNews } from "./types";

export const showcaseNews: ShowcaseNews[] = [
  {
    id: "winter-cup-final-four",
    theme: "tournament",
    title: {
      en: "Nova Strike reach the Winter Cup semifinals",
      pl: "Nova Strike w półfinale Winter Cup",
    },
    excerpt: {
      en: "Eight teams started and four remain. Nova Strike beat Crimson Wolves to earn a semifinal against Iron Vanguard.",
      pl: "Z ośmiu drużyn zostały cztery. Nova Strike pokonali Crimson Wolves i zagrają w półfinale z Iron Vanguard.",
    },
    publishedAt: "2026-12-08T19:10:00+01:00",
    readMinutes: 4,
    stats: [
      { label: { en: "Prize pool", pl: "Pula nagród" }, value: "5 000 PLN" },
      { label: { en: "Viewers", pl: "Widzowie" }, value: "2.4K" },
      { label: { en: "Format", pl: "Format" }, value: "BO3" },
    ],
    teams: ["nova-strike", "crimson-wolves"],
  },
  {
    id: "night-cup-registration",
    theme: "community",
    title: {
      en: "Four teams enter Nocny Cup #14",
      pl: "Cztery drużyny w Nocnym Cup #14",
    },
    excerpt: {
      en: "Black Mamba and Orbital Kings are among the first four teams in the sixteen-slot event.",
      pl: "Black Mamba i Orbital Kings są wśród pierwszych czterech drużyn turnieju, w którym jest miejsce dla szesnastu ekip.",
    },
    publishedAt: "2026-12-08T15:30:00+01:00",
    readMinutes: 2,
    stats: [
      { label: { en: "Slots", pl: "Sloty" }, value: "4/16" },
      { label: { en: "Prize pool", pl: "Pula nagród" }, value: "1 500 PLN" },
      { label: { en: "Starts", pl: "Start" }, value: "13.12" },
    ],
    teams: ["black-mamba", "orbital-kings"],
  },
  {
    id: "valorant-showdown-announced",
    theme: "tournament",
    title: {
      en: "Valorant Showdown offers a 3 000 PLN prize pool",
      pl: "3 000 PLN w puli nagród Valorant Showdown",
    },
    excerpt: {
      en: "Polar Echo and Neon Havoc enter a single-elimination event. One map decides each match.",
      pl: "Polar Echo i Neon Havoc wystąpią w turnieju z pojedynczą eliminacją. O wyniku każdego meczu zdecyduje jedna mapa.",
    },
    publishedAt: "2026-12-07T12:00:00+01:00",
    readMinutes: 3,
    stats: [
      { label: { en: "Slots", pl: "Sloty" }, value: "3/16" },
      { label: { en: "Prize pool", pl: "Pula nagród" }, value: "3 000 PLN" },
      { label: { en: "Starts", pl: "Start" }, value: "19.12" },
    ],
    teams: ["polar-echo", "neon-havoc"],
  },
  {
    id: "iron-vanguard-signing",
    theme: "transfer",
    title: {
      en: "Iron Vanguard sign a new AWPer and open two trial spots",
      pl: "Iron Vanguard z nowym AWP-erem i dwoma miejscami na testy",
    },
    excerpt: {
      en: "The German roster reshuffles ahead of the New Year Clash and invites entry fraggers to trial.",
      pl: "Niemiecki skład przetasowuje rotację przed New Year Clash i zaprasza entry fraggerów na testy.",
    },
    publishedAt: "2026-12-06T21:00:00+01:00",
    readMinutes: 3,
    stats: [
      { label: { en: "Rating", pl: "Rating" }, value: "2304" },
      { label: { en: "Win rate", pl: "Win rate" }, value: "70%" },
      { label: { en: "Open spots", pl: "Wolne miejsca" }, value: "2" },
    ],
    teams: ["iron-vanguard"],
  },
  {
    id: "captain-interview",
    theme: "interview",
    title: {
      en: "Interview: how Polar Echo built a five-stack from the recruitment board",
      pl: "Wywiad: jak Polar Echo zbudowali skład z tablicy rekrutacji",
    },
    excerpt: {
      en: "Five strangers, one listing and eleven weeks later a top-four Valorant roster. The captain explains the process.",
      pl: "Pięciu nieznajomych, jedno ogłoszenie i jedenaście tygodni później skład z czołówki Valorant. Kapitan opowiada, jak to zrobili.",
    },
    publishedAt: "2026-12-05T18:20:00+01:00",
    readMinutes: 6,
    stats: [
      { label: { en: "Record", pl: "Bilans" }, value: "24-12" },
      { label: { en: "Round balance", pl: "Bilans rund" }, value: "+97" },
      { label: { en: "Read", pl: "Czytane" }, value: "1.9K" },
    ],
    teams: ["polar-echo"],
  },
  {
    id: "captain-guide-veto",
    theme: "guide",
    title: {
      en: "Captain's guide: ban order, side picks and why map veto decides series",
      pl: "Poradnik kapitana: kolejność banów, wybór stron i dlaczego veto wygrywa serie",
    },
    excerpt: {
      en: "A practical walkthrough of the live veto used in CGP events, with examples from the Winter Cup.",
      pl: "Praktyczny przewodnik po żywym veto używanym w turniejach CGP, z przykładami z Winter Cup.",
    },
    publishedAt: "2026-12-04T10:00:00+01:00",
    readMinutes: 8,
    stats: [
      { label: { en: "Chapters", pl: "Rozdziały" }, value: "5" },
      { label: { en: "Read", pl: "Czytane" }, value: "3.1K" },
      { label: { en: "Saved", pl: "Zapisane" }, value: "412" },
    ],
    teams: [],
  },
];
