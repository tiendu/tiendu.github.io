// Game parameters, not real-world animal husbandry requirements.
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const LIMITS = Object.freeze({ fish: 30, plants: 20, decor: 12, food: 60, broods: 15, carcasses: 30 });

export const SPECIES = Object.freeze({
  guppy: {
    label: "Guppy", layer: "mid", matureDays: 2, lifespanDays: 16,
    speed: 0.112, load: 0.8, breedDays: 2.5, brood: 2, reproduction: "live", hatchHours: 6,
    colors: ["#e4bc73", "#e4797d", "#8fc7cb", "#bca1e5", "#92cb97"],
  },
  neon: {
    label: "Neon tetra", layer: "mid", matureDays: 2.4, lifespanDays: 21,
    speed: 0.15, load: 0.55, breedDays: 3.2, brood: 2, reproduction: "eggs", hatchHours: 5, school: true,
    colors: ["#57d9eb", "#7cc4ff", "#83efca"],
  },
  betta: {
    label: "Betta", layer: "upper", matureDays: 3, lifespanDays: 25,
    speed: 0.065, load: 1.6, breedDays: 0, brood: 0,
    colors: ["#df707b", "#a29ae8", "#6098ef", "#ef9f69", "#87c9c6"],
  },
  angelfish: {
    label: "Angelfish", layer: "mid", matureDays: 3, lifespanDays: 30,
    speed: 0.075, load: 2.0, breedDays: 4, brood: 1, reproduction: "eggs", hatchHours: 8,
    colors: ["#ddd5b7", "#e3a25b", "#a8b9c9"],
  },
  cory: {
    label: "Corydoras", layer: "bottom", matureDays: 2.7, lifespanDays: 24,
    speed: 0.085, load: 0.85, scavenge: 0.065, breedDays: 3.4, brood: 2, reproduction: "eggs", hatchHours: 6,
    colors: ["#c2ab91", "#b3bdbe", "#e1cba3"],
  },
  shrimp: {
    label: "Cherry shrimp", layer: "bottom", matureDays: 1.7, lifespanDays: 12,
    speed: 0.052, load: 0.25, cleaner: 0.13, graze: 0.45, scavenge: 0.30, breedDays: 2.5, brood: 2, reproduction: "carried", hatchHours: 6,
    colors: ["#ee776e", "#f6b16c", "#e9d77c", "#8ebfe7"],
  },
  snail: {
    label: "Nerite snail", layer: "bottom", matureDays: 3, lifespanDays: 28,
    speed: 0.014, load: 0.25, cleaner: 0.15, graze: 0.52, scavenge: 0.20, breedDays: 0, brood: 0,
    colors: ["#d4b27a", "#b5a28a", "#a6bea3"],
  },
  kuhli: {
    label: "Kuhli loach", layer: "bottom", matureDays: 3, lifespanDays: 28,
    speed: 0.085, load: 0.7, scavenge: 0.16, breedDays: 0,
    colors: ["#c9a26e", "#d2b38a", "#b98865"],
  },
  oto: {
    label: "Otocinclus", layer: "bottom", matureDays: 2.5, lifespanDays: 24,
    speed: 0.066, load: 0.5, cleaner: 0.10, graze: 0.40, scavenge: 0.10, breedDays: 0,
    colors: ["#b8bfa0", "#b5a17e", "#bad1bc"],
  },
  endler: {
    label: "Endler", layer: "mid", matureDays: 1.5, lifespanDays: 15,
    speed: 0.13, load: 0.55, school: true, breedDays: 2.2, brood: 2, reproduction: "live", hatchHours: 5,
    colors: ["#f3ab64", "#76d8ac", "#ef8479", "#b5a4ec"],
  },
  gourami: {
    label: "Dwarf gourami", layer: "upper", matureDays: 3, lifespanDays: 27,
    speed: 0.065, load: 1.4, breedDays: 3.5, brood: 2, reproduction: "eggs", hatchHours: 7,
    colors: ["#e79c78", "#80c6da", "#d8a1a9"],
  },
  amano: {
    label: "Amano shrimp", layer: "bottom", matureDays: 2.5, lifespanDays: 22,
    speed: 0.052, load: 0.3, cleaner: 0.14, graze: 0.50, scavenge: 0.35, breedDays: 0,
    colors: ["#9abeb3", "#b7bda5", "#b3c7d2"],
  },
  chili: {
    label: "Chili rasbora", layer: "mid", matureDays: 1.8, lifespanDays: 16,
    speed: 0.123, load: 0.35, school: true, breedDays: 2.6, brood: 2, reproduction: "eggs", hatchHours: 5,
    colors: ["#eb675e", "#f39a71", "#d75f72"],
  },
  hillstream: {
    label: "Hillstream loach", layer: "bottom", matureDays: 2.8, lifespanDays: 26,
    speed: 0.061, load: 0.55, cleaner: 0.11, graze: 0.32, scavenge: 0.08, biofilm: 0.28, breedDays: 0,
    colors: ["#c8bf92", "#a5ae91", "#c2a77f"],
  },
  crayfish: {
    label: "Dwarf crayfish", layer: "bottom", matureDays: 2.8, lifespanDays: 23,
    speed: 0.045, load: 0.85, cleaner: 0.06, scavenge: 0.37, graze: 0.06, biofilm: 0.12,
    breedDays: 3.8, brood: 2, reproduction: "carried", hatchHours: 9,
    colors: ["#e88951", "#e4b478", "#9eb4c2"],
  },
  ramshorn: {
    label: "Ramshorn snail", layer: "bottom", matureDays: 1.5, lifespanDays: 18,
    speed: 0.019, load: 0.19, cleaner: 0.16, graze: 0.31, scavenge: 0.18, biofilm: 0.30,
    breedDays: 1.6, brood: 3, reproduction: "eggs", hatchHours: 6, hermaphrodite: true,
    colors: ["#d29282", "#cdad79", "#a096bc"],
  },
  clam: {
    label: "Freshwater clam", layer: "bottom", matureDays: 3, lifespanDays: 30,
    speed: 0, load: 0.15, cleaner: 0.12, filter: 0.18, breedDays: 0,
    colors: ["#b8aa83", "#a9b3a2", "#c3ac9a"],
  },
});

export const PLANTS = Object.freeze({
  grass: { label: "Dwarf hairgrass", layer: "bottom", days: 1.7, spreadDays: 2.4, absorb: 0.075, color: "#85a956" },
  vallisneria: { label: "Vallisneria", layer: "bottom", days: 2.8, spreadDays: 3.9, absorb: 0.10, color: "#649b78" },
  anubias: { label: "Anubias", layer: "bottom", days: 4.2, spreadDays: 6.0, absorb: 0.055, color: "#52865d" },
  moss: { label: "Java moss", layer: "bottom", days: 2.2, spreadDays: 3.0, absorb: 0.085, color: "#829d51" },
  frogbit: { label: "Amazon frogbit", layer: "surface", days: 2.0, spreadDays: 2.1, absorb: 0.10, color: "#a2b76d" },
  duckweed: { label: "Duckweed", layer: "surface", days: 1.1, spreadDays: 1.5, absorb: 0.075, color: "#a6c77c" },
  lily: { label: "Water lily", layer: "surface", days: 3.9, absorb: 0.09, color: "#a5ba75" },
  ludwigia: { label: "Red Ludwigia", layer: "bottom", days: 3.4, spreadDays: 4.5, absorb: 0.09, color: "#b16e61" },
  rotala: { label: "Rotala", layer: "bottom", days: 2.8, spreadDays: 4.2, absorb: 0.10, color: "#b7a36e" },
  marimo: { label: "Marimo", layer: "bottom", days: 4.8, spreadDays: 6.0, absorb: 0.048, color: "#749e67" },
  fern: { label: "Java fern", layer: "bottom", days: 4.2, spreadDays: 5.8, absorb: 0.075, color: "#6b9f68" },
});

export const DECOR = Object.freeze({
  rock: { label: "Stone", color: "#647c7c" },
  cave: { label: "Stone cave", color: "#788780" },
  wood: { label: "Driftwood", color: "#9b8061" },
});

export function stageOf(fish) {
  const ratio = fish.growthHours / (SPECIES[fish.species].matureDays * 24);
  return ratio >= 1 ? 2 : ratio >= 0.43 ? 1 : 0;
}
export const STAGE_LABELS = ["Juvenile", "Young", "Mature"];

export const TEMPERAMENTS = ["Timid", "Curious", "Bold", "Territorial"];
export function personalityOf(fish) {
  return Number.isInteger(fish.temperament) && TEMPERAMENTS[fish.temperament] ? fish.temperament : (Math.imul(fish.id, 2654435761) >>> 16) % 4;
}
export const isFry = (fish, now) => fish.generation > 1 && now - fish.bornAt < 8 * HOUR;

// v1–v3 timing parameters, for proportionate save migration only.
export const LEGACY_TIMINGS = Object.freeze({"guppy":[7,48,8,48],"neon":[9,60,12,24],"betta":[12,75,0,0],"angelfish":[14,90,16,48],"cory":[11,68,13,36],"shrimp":[7,38,8,48],"snail":[12,85,0,0],"kuhli":[12,90,0,0],"oto":[10,70,0,0],"endler":[6,45,7,36],"gourami":[13,78,15,36],"amano":[10,64,0,0],"clam":[12,100,0,0]});
