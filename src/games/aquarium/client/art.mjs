import { SPECIES, stageOf, isFry } from "../species.mjs";
import { sculptFish, CREATURE_FORMS, VOLUME_MATERIALS, VOLUME_LEVELS } from "./fish-sprites.mjs";
import { normalizeGenes } from "../genetics.mjs";

export function artHash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// Shared substrate cues: motion can seek an actual glyph that the renderer
// would draw rather than an arbitrary invisible spot on the floor.
export function sedimentMarks(x, detritus, terrainSeed) {
  const deposit = artHash(x * 2.17 + terrainSeed * 19 + 512);
  return {
    top: deposit < detritus * 0.0075 ? (deposit < detritus * 0.0018 ? "o" : deposit < detritus * 0.0035 ? ":" : ",") : "",
    buried: artHash(x * 7.31 + 721) < Math.max(0, detritus - 8) * 0.005 ? ";" : "",
    above: artHash(x * 4.61 + 189) < Math.max(0, detritus - 15) * 0.0045 ? (detritus > 50 ? "," : ".") : "",
  };
}

export function algaeDeposit(x, algae, terrainSeed) {
  const chance = artHash(x * 1.21 + terrainSeed * 317);
  return chance < algae / 105 ? (chance < algae / 190 ? ";" : ",") : "";
}

export function biofilmDeposit(x, film, terrainSeed) {
  const chance=artHash(x*3.73+terrainSeed*113+842);
  return chance<(film||0)/180?(chance<(film||0)/330?":":"."):"";
}

export function mixColor(a, b, amount) {
  const t = Math.max(0, Math.min(1, amount));
  const mix = i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return "#" + [1, 3, 5].map(i => mix(i).toString(16).padStart(2, "0")).join("");
}

// Geometry is cached by bounded appearance states, independent of resident
// ID and random simulation state. Limit memory even in long-lived tanks.
const artCache = new Map();
const MAX_ART_CACHE = 1024;
// Adult reference lengths, in fine glyphs at medium depth/desktop normal.
// These are illustrative proportions, not aquarium husbandry measurements.
// The smallest species deliberately have a visual minimum to remain legible.
export const ADULT_LENGTH = Object.freeze({
  angelfish:36, betta:30, gourami:27, kuhli:27, crayfish:22,
  cory:20, hillstream:19, guppy:18, oto:17, endler:15, amano:14,
  neon:13, snail:12, ramshorn:12, shrimp:11, clam:11, chili:10
});
export function perspectiveScale(fish,motion={}) {
  // Standalone full-resolution anatomy (e.g. the art catalogue) is unchanged.
  if(!Number.isFinite(motion.z)&&!Number.isFinite(motion.viewScale))return 1;
  const depth=Math.round(Math.max(0,Math.min(1,Number.isFinite(motion.z)?motion.z:.5))*10)/10;
  const view=Number.isFinite(motion.viewScale)?Math.max(.45,Math.min(1.32,motion.viewScale)):1;
  const form=CREATURE_FORMS[fish.species];
  const scale=(ADULT_LENGTH[fish.species]/form.width)*(.74+.52*depth)*view;
  // Minimum sampled anatomy, before tail compression. Juveniles remain
  // distinctly smaller; shrimp/snails never turn into a single ambiguous dot.
  const stage=stageOf(fish),genes=normalizeGenes(fish.genes,fish.id);
  const size=[.56,.79,1][stage]*[.90,1,1.10][genes.size];
  const minimum=[7.5,9,10.5][stage]/(form.width*size);
  return Math.max(Math.ceil(minimum*40)/40,Math.round(scale*40)/40);
}
export function fishArt(fish, motion = {}, now = null) {
  const stage = stageOf(fish), genes = normalizeGenes(fish.genes, fish.id);
  const wave = Math.sin(motion.tail ?? motion.phase ?? fish.id);
  const pose = wave > 0.35 ? 1 : wave < -0.35 ? -1 : 0;
  const turning = (motion.turn || 0) > 0.65 ? 2 : (motion.turn || 0) > 0.28 ? 1 : 0;
  const fry = Number.isFinite(now) && isFry(fish, now);
  const scale = perspectiveScale(fish,motion);
  // Keep extra articulation on the silhouettes where it can be seen.
  const finPose=stage>0&&scale*CREATURE_FORMS[fish.species].width>=16&&
    ["betta","angelfish","gourami","guppy","cory","kuhli"].includes(fish.species)&&Number.isFinite(motion.finPhase)
    ? (Math.sin(motion.finPhase)>.15?1:-1):0;
  const key = [fish.species, stage, genes.size, genes.fins, genes.pattern, pose, turning, fry,scale,finPose].join(":");
  let shape = artCache.get(key);
  if (!shape) {
    shape = sculptFish(fish.species, stage, genes, pose, turning, fry,scale,finPose);
    Object.freeze(shape.lines);
    for (const row of shape.materials) Object.freeze(row);
    Object.freeze(shape.materials);
    Object.freeze(shape);
    if (artCache.size >= MAX_ART_CACHE) artCache.delete(artCache.keys().next().value);
    artCache.set(key, shape);
  }else{
    // LRU: repeated schooling poses survive uncommon one-off anatomy.
    artCache.delete(key);artCache.set(key,shape);
  }
  return { ...shape, pattern: genes.pattern, color: SPECIES[fish.species].colors[fish.color] };
}

const ACCENTS = {
  neon: "#fa686d", endler: "#ffac45", gourami: "#f1aa64",
  guppy: "#efc77e", betta: "#ca9ce8", cory: "#e3c49a",
  shrimp: "#ffa69b", amano: "#d6e0c1", kuhli: "#e5ae68", chili:"#fb6d5a", hillstream:"#e1cd96", crayfish:"#f4a35d", ramshorn:"#bf8061",
};
const STRIPES = { neon: "#69fbff", gourami: "#70cddd", endler: "#7be5b2" };

// Quantized normals give each material a restrained palette of nine
// luminance levels. Compute only the colors actually used by this sprite.
export function fishColors(fish, base) {
  const accent = fish.rare ? mixColor(base, "#f7e6c5", .48) : ACCENTS[fish.species] ?? mixColor(base, "#ece0b9", .42);
  const colors = {
    body: base, back: mixColor(base,"#305260",.30), belly: mixColor(base,"#e7e5d4",.61),
    fin: mixColor(base,"#9ab8bf",.22), tail: mixColor(base,accent,.32), accent,
    stripe: fish.rare ? mixColor(base,"#fff0c9",.35) : STRIPES[fish.species] ?? mixColor(base,"#9adad0",.45),
    shadow: mixColor(base,"#23303b",.63), ray: mixColor(base,"#dfd9bc",.34),
    shell: mixColor(base,"#e2cfa5",.20), eye: "#f8ebd6", mouth: "#597277",
  };
  const palette = [];
  return materialCode => {
    if (palette[materialCode]) return palette[materialCode];
    const material=VOLUME_MATERIALS[Math.floor(materialCode / VOLUME_LEVELS)] ?? "body";
    const light=(materialCode % VOLUME_LEVELS)/(VOLUME_LEVELS-1);
    if(material==="eye") return palette[materialCode]=colors.eye;
    const shaded=mixColor("#20313b",colors[material],.40+.60*light);
    return palette[materialCode]=mixColor(shaded,"#fff4db",Math.max(0,light-.65)*.64);
  };
}
export function fishGlyphColor(fish, art, base, glyph, x, y) {
  return fishColors(fish,base)(art.materials[y]?.[x] ?? 0);
}

export function substrateAt(x, cols, rows, seed) {
  const nx = x / Math.max(1, cols - 1);
  const wave = Math.sin(nx * Math.PI * 3.2 + seed) * 1.1 + Math.sin(nx * Math.PI * 6.4 + seed * 0.33) * 0.42;
  // A rolling bed, shared by geometry, waste and creature motion.
  return Math.max(0, rows - 3 - Math.max(0, Math.round(wave + .50)));
}

export function monochromeColor(color) {
  const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
  const luma = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722).toString(16).padStart(2, "0");
  return "#" + luma.repeat(3);
}
