import type { ShowcaseNews } from "./types";

export const showcaseNews: ShowcaseNews[] = [
  {
    id: "winter-cup-final-four",
    theme: "tournament",
    title: {
      en: "Winter Cup enters the final four: Nova Strike lead the upper bracket",
      pl: "Winter Cup w czołowej czwórce: Nova Strike prowadzą górną drabinkę",
    },
    excerpt: {
      en: "Sixteen teams started, four are left. Tonight's upper bracket final decides who skips the grand final qualifier.",
      pl: "Wystartowało szesnaście drużyn, zostały cztery. Dzisiejszy finał górnej drabinki zdecyduje, kto ominie kwalifikacje do wielkiego finału.",
    },
    publishedAt: "2026-12-08T19:10:00+01:00",
    readMinutes: 4,
    stats: [
      { label: { en: "Prize pool", pl: "Pula nagród" }, value: "5 000 PLN" },
      { label: { en: "Viewers", pl: "Widzowie" }, value: "2.4K" },
      { label: { en: "Maps played", pl: "Rozegrane mapy" }, value: "41" },
    ],
    teams: ["nova-strike", "crimson-wolves"],
  },
  {
    id: "night-cup-registration",
    theme: "community",
    title: {
      en: "Nocny Cup #14: two slots left, registration closes Friday",
      pl: "Nocny Cup #14: zostały dwa sloty, zapisy do piątku",
    },
    excerpt: {
      en: "Fourteen of sixteen teams are in. Captains can still lock a full roster until Friday 20:00.",
      pl: "Zgłosiło się czternaście z szesnastu drużyn. Kapitanowie mogą zgłosić pełny skład do piątku do 20:00.",
    },
    publishedAt: "2026-12-08T15:30:00+01:00",
    readMinutes: 2,
    stats: [
      { label: { en: "Slots", pl: "Sloty" }, value: "14/16" },
      { label: { en: "Prize pool", pl: "Pula nagród" }, value: "1 500 PLN" },
      { label: { en: "Starts", pl: "Start" }, value: "13.12" },
    ],
    teams: ["black-mamba", "orbital-kings"],
  },
  {
    id: "valorant-showdown-announced",
    theme: "tournament",
    title: {
      en: "Valorant Showdown announced: Swiss stage and a 3 000 PLN prize pool",
      pl: "Zapowiedź Valorant Showdown: faza szwajcarska i 3 000 PLN puli nagród",
    },
    excerpt: {
      en: "The first Valorant event on CGP uses a Swiss stage followed by a single-elimination playoff.",
      pl: "Pierwszy turniej Valorant na CGP: faza szwajcarska, a po niej playoffy w pojedynczej eliminacji.",
    },
    publishedAt: "2026-12-07T12:00:00+01:00",
    readMinutes: 3,
    stats: [
      { label: { en: "Slots", pl: "Sloty" }, value: "9/16" },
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
