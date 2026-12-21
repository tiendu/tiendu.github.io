// Game parameters, not real-world animal husbandry requirements.
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
export const LIMITS = Object.freeze({ fish: 30, plants: 20, decor: 12, food: 60, broods: 15, carcasses: 30 });

export const SPECIES = Object.freeze({
  guppy: {
    label: "Guppy", layer: "mid", matureDays: 7, lifespanDays: 48,
    speed: 0.112, load: 0.8, breedDays: 8, brood: 2, reproduction: "live", hatchHours: 48,
    colors: ["#e4bc73", "#e4797d", "#8fc7cb", "#bca1e5", "#92cb97"],
    sprites: [
      ["}/o>"],
      ["\\  ", "}>o>", "/  "],
      ["\\     ", "}>==o>", "/     "],
    ],
  },
  neon: {
    label: "Neon tetra", layer: "mid", matureDays: 9, lifespanDays: 60,
    speed: 0.15, load: 0.55, breedDays: 12, brood: 2, reproduction: "eggs", hatchHours: 24, school: true,
    colors: ["#57d9eb", "#7cc4ff", "#83efca"],
    sprites: [
      ["><o>"],
      ["><=o>"],
      ["><==o>"],
    ],
  },
  betta: {
    label: "Betta", layer: "upper", matureDays: 12, lifespanDays: 75,
    speed: 0.065, load: 1.6, breedDays: 0, brood: 0,
    colors: ["#df707b", "#a29ae8", "#6098ef", "#ef9f69", "#87c9c6"],
    sprites: [
      ["}>o>"],
      ["\\\   ", "}))=o>", "///   "],
      ["\\\\    ", "}))==o>", "////   "],
    ],
  },
  angelfish: {
    label: "Angelfish", layer: "mid", matureDays: 14, lifespanDays: 90,
    speed: 0.075, load: 2.0, breedDays: 16, brood: 1, reproduction: "eggs", hatchHours: 48,
    colors: ["#ddd5b7", "#e3a25b", "#a8b9c9"],
    sprites: [
      [" / ", "<o>", " \\ "],
      ["  /|", "><=o>", "  \\|"],
      ["   /|", "  /#|", "><##o>", "  \\#|", "   \\|"],
    ],
  },
  cory: {
    label: "Corydoras", layer: "bottom", matureDays: 11, lifespanDays: 68,
    speed: 0.085, load: 0.85, scavenge: 0.065, breedDays: 13, brood: 2, reproduction: "eggs", hatchHours: 36,
    colors: ["#c2ab91", "#b3bdbe", "#e1cba3"],
    sprites: [
      ["<.o>"],
      ["  /\\ ", "><:o_"],
      ["   /\\ ", "><::o_", "   /  "],
    ],
  },
  shrimp: {
    label: "Cherry shrimp", layer: "bottom", matureDays: 7, lifespanDays: 38,
    speed: 0.052, load: 0.25, cleaner: 0.13, graze: 0.45, scavenge: 0.30, breedDays: 8, brood: 2, reproduction: "carried", hatchHours: 48,
    colors: ["#ee776e", "#f6b16c", "#e9d77c", "#8ebfe7"],
    sprites: [
      ["~o"],
      ["~(o'"],
      ["~((o'", "  ,, "],
    ],
  },
  snail: {
    label: "Nerite snail", layer: "bottom", matureDays: 12, lifespanDays: 85,
    speed: 0.014, load: 0.25, cleaner: 0.15, graze: 0.52, scavenge: 0.20, breedDays: 0, brood: 0,
    colors: ["#d4b27a", "#b5a28a", "#a6bea3"],
    sprites: [
      ["@_"],
      ["(@)_"],
      [" /@\\ ", "(_@)_"],
    ],
  },
  kuhli: {
    label: "Kuhli loach", layer: "bottom", matureDays: 12, lifespanDays: 90,
    speed: 0.085, load: 0.7, scavenge: 0.16, breedDays: 0,
    colors: ["#c9a26e", "#d2b38a", "#b98865"],
    sprites: [["~o>"], ["~:~:o>"], ["~:~:~:~o>"]],
  },
  oto: {
    label: "Otocinclus", layer: "bottom", matureDays: 10, lifespanDays: 70,
    speed: 0.066, load: 0.5, cleaner: 0.10, graze: 0.40, scavenge: 0.10, breedDays: 0,
    colors: ["#b8bfa0", "#b5a17e", "#bad1bc"],
    sprites: [["<o_"], ["><:o_"], ["  /\\", "><::o_", "   -"]],
  },
  endler: {
    label: "Endler", layer: "mid", matureDays: 6, lifespanDays: 45,
    speed: 0.13, load: 0.55, school: true, breedDays: 7, brood: 2, reproduction: "live", hatchHours: 36,
    colors: ["#f3ab64", "#76d8ac", "#ef8479", "#b5a4ec"],
    sprites: [["}<o>"], ["}=o>"], ["}/", "}>#o>", "}\\"]],
  },
  gourami: {
    label: "Dwarf gourami", layer: "upper", matureDays: 13, lifespanDays: 78,
    speed: 0.065, load: 1.4, breedDays: 15, brood: 2, reproduction: "eggs", hatchHours: 36,
    colors: ["#e79c78", "#80c6da", "#d8a1a9"],
    sprites: [["<o>"], [" /--", "><#o>", "  \\,"], ["  /---\\", "><##=o>", "  \\__/","    | |"]],
  },
  amano: {
    label: "Amano shrimp", layer: "bottom", matureDays: 10, lifespanDays: 64,
    speed: 0.052, load: 0.3, cleaner: 0.14, graze: 0.50, scavenge: 0.35, breedDays: 0,
    colors: ["#9abeb3", "#b7bda5", "#b3c7d2"],
    sprites: [["~o"], ["~(:o'"], ["~(:((o--", "  ,,,,"]],
  },
  clam: {
    label: "Freshwater clam", layer: "bottom", matureDays: 12, lifespanDays: 100,
    speed: 0, load: 0.15, cleaner: 0.12, filter: 0.18, breedDays: 0,
    colors: ["#b8aa83", "#a9b3a2", "#c3ac9a"],
    sprites: [["(_)"], [" /\\", "(__)"], [" /^^\\", "(_||_)"]],
  },

});

export const PLANTS = Object.freeze({
  grass: { label: "Dwarf hairgrass", layer: "bottom", days: 6, spreadDays: 8, absorb: 0.075, color: "#85a956" },
  vallisneria: { label: "Vallisneria", layer: "bottom", days: 10, spreadDays: 13, absorb: 0.10, color: "#649b78" },
  anubias: { label: "Anubias", layer: "bottom", days: 15, absorb: 0.055, color: "#52865d" },
  moss: { label: "Java moss", layer: "bottom", days: 8, spreadDays: 10, absorb: 0.085, color: "#829d51" },
  frogbit: { label: "Amazon frogbit", layer: "surface", days: 7, spreadDays: 7, absorb: 0.10, color: "#a2b76d" },
  duckweed: { label: "Duckweed", layer: "surface", days: 4, spreadDays: 5, absorb: 0.075, color: "#a6c77c" },
  lily: { label: "Water lily", layer: "surface", days: 14, absorb: 0.09, color: "#a5ba75" },
  ludwigia: { label: "Red Ludwigia", layer: "bottom", days: 12, spreadDays: 15, absorb: 0.09, color: "#b16e61" },
  rotala: { label: "Rotala", layer: "bottom", days: 10, spreadDays: 14, absorb: 0.10, color: "#b7a36e" },
  fern: { label: "Java fern", layer: "bottom", days: 15, absorb: 0.075, color: "#6b9f68" },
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
export const isFry = (fish, now) => fish.generation > 1 && now - fish.bornAt < 36 * HOUR;
