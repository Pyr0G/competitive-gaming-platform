import type { RankTier } from "../../components/art/RankBadge";
import type { Game, ShowcasePlayer, ShowcaseTeam } from "./types";

const rolesByGame: Record<Game, string[]> = {
  cs2: ["IGL", "Entry", "AWP", "Support", "Lurker"],
  valorant: ["IGL", "Duelist", "Controller", "Sentinel", "Initiator"],
};

const tiers: RankTier[] = [
  "bronze",
  "silver",
  "gold",
  "platinum",
  "diamond",
  "champion",
];

function roster(game: Game, handles: string[], top: number): ShowcasePlayer[] {
  return handles.map((handle, index) => ({
    handle,
    role: rolesByGame[game][index],
    tier: tiers[Math.max(0, Math.min(5, top - (index === 0 ? 0 : index % 2)))],
    captain: index === 0,
  }));
}

type Seed = {
  id: string;
  name: string;
  tag: string;
  game: Game;
  country: string;
  rating: number;
  won: number;
  lost: number;
  roundBalance: number;
  form: string;
  handles: string[];
  top: number;
  founded: string;
  recruiting: boolean;
};

const seeds: Seed[] = [
  {
    id: "nova-strike",
    name: "Nova Strike",
    tag: "NVS",
    game: "cs2",
    country: "pl",
    rating: 2418,
    won: 31,
    lost: 7,
    roundBalance: 184,
    form: "WWWLW",
    handles: ["kovalsky", "ryzen", "frostbyte", "m1nt", "ghostwire"],
    top: 5,
    founded: "2026-02-11",
    recruiting: false,
  },
  {
    id: "crimson-wolves",
    name: "Crimson Wolves",
    tag: "CWF",
    game: "cs2",
    country: "se",
    rating: 2371,
    won: 28,
    lost: 9,
    roundBalance: 151,
    form: "WLWWW",
    handles: ["lykan", "bjorn", "vesper", "ashen", "tundra"],
    top: 5,
    founded: "2026-01-20",
    recruiting: false,
  },
  {
    id: "iron-vanguard",
    name: "Iron Vanguard",
    tag: "IVG",
    game: "cs2",
    country: "de",
    rating: 2304,
    won: 26,
    lost: 11,
    roundBalance: 118,
    form: "LWWWL",
    handles: ["stahl", "reaper", "oxide", "klaus", "volt"],
    top: 4,
    founded: "2026-03-02",
    recruiting: true,
  },
  {
    id: "polar-echo",
    name: "Polar Echo",
    tag: "PEC",
    game: "valorant",
    country: "pl",
    rating: 2266,
    won: 24,
    lost: 12,
    roundBalance: 97,
    form: "WWLWL",
    handles: ["aurora", "snowfall", "kryo", "lumen", "hush"],
    top: 4,
    founded: "2026-03-18",
    recruiting: true,
  },
  {
    id: "black-mamba",
    name: "Black Mamba",
    tag: "BMB",
    game: "cs2",
    country: "pl",
    rating: 2198,
    won: 22,
    lost: 13,
    roundBalance: 64,
    form: "LWLWW",
    handles: ["venom", "coil", "scale", "fang", "mirage"],
    top: 4,
    founded: "2026-02-27",
    recruiting: false,
  },
  {
    id: "neon-havoc",
    name: "Neon Havoc",
    tag: "NHV",
    game: "valorant",
    country: "se",
    rating: 2143,
    won: 20,
    lost: 14,
    roundBalance: 41,
    form: "WLLWW",
    handles: ["glitch", "pulse", "arcade", "synth", "flux"],
    top: 3,
    founded: "2026-04-05",
    recruiting: true,
  },
  {
    id: "silent-forge",
    name: "Silent Forge",
    tag: "SFG",
    game: "cs2",
    country: "cz",
    rating: 2087,
    won: 18,
    lost: 15,
    roundBalance: 12,
    form: "LWLLW",
    handles: ["anvil", "ember", "quench", "slag", "hammer"],
    top: 3,
    founded: "2026-04-22",
    recruiting: false,
  },
  {
    id: "apex-rift",
    name: "Apex Rift",
    tag: "APX",
    game: "valorant",
    country: "de",
    rating: 2031,
    won: 16,
    lost: 16,
    roundBalance: -8,
    form: "WLWLL",
    handles: ["zenith", "rift", "caliber", "nimbus", "wraith"],
    top: 3,
    founded: "2026-05-09",
    recruiting: true,
  },
  {
    id: "orbital-kings",
    name: "Orbital Kings",
    tag: "OKG",
    game: "cs2",
    country: "pl",
    rating: 1974,
    won: 14,
    lost: 17,
    roundBalance: -39,
    form: "LLWLW",
    handles: ["apogee", "perigee", "nova", "comet", "kepler"],
    top: 2,
    founded: "2026-05-30",
    recruiting: true,
  },
  {
    id: "dust-runners",
    name: "Dust Runners",
    tag: "DRN",
    game: "cs2",
    country: "ua",
    rating: 1912,
    won: 12,
    lost: 18,
    roundBalance: -66,
    form: "LWLLL",
    handles: ["sahara", "mirage_x", "dune", "sirocco", "nomad"],
    top: 2,
    founded: "2026-06-14",
    recruiting: false,
  },
  {
    id: "pixel-reapers",
    name: "Pixel Reapers",
    tag: "PXR",
    game: "valorant",
    country: "pl",
    rating: 1860,
    won: 10,
    lost: 19,
    roundBalance: -92,
    form: "LLWLL",
    handles: ["sprite", "glitchy", "bitrate", "dither", "voxel"],
    top: 2,
    founded: "2026-07-03",
    recruiting: true,
  },
  {
    id: "gamma-ray",
    name: "Gamma Ray",
    tag: "GMR",
    game: "cs2",
    country: "nl",
    rating: 1803,
    won: 8,
    lost: 21,
    roundBalance: -121,
    form: "LLLWL",
    handles: ["isotope", "photon", "quark", "muon", "lepton"],
    top: 1,
    founded: "2026-08-19",
    recruiting: true,
  },
];

export const showcaseTeams: ShowcaseTeam[] = seeds.map((seed) => ({
  id: seed.id,
  name: seed.name,
  tag: seed.tag,
  game: seed.game,
  country: seed.country,
  rating: seed.rating,
  won: seed.won,
  lost: seed.lost,
  roundBalance: seed.roundBalance,
  form: seed.form.split("") as ("W" | "L")[],
  roster: roster(seed.game, seed.handles, seed.top),
  founded: seed.founded,
  recruiting: seed.recruiting,
}));

export function findShowcaseTeam(id: string) {
  return showcaseTeams.find((team) => team.id === id);
}

export function winRate(team: Pick<ShowcaseTeam, "won" | "lost">) {
  const total = team.won + team.lost;
  return total ? Math.round((team.won / total) * 100) : 0;
}
