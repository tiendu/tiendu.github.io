import { SPECIES, stageOf, isFry } from "../species.mjs";
import { sculptFish, VOLUME_MATERIALS, VOLUME_LEVELS } from "./fish-sprites.mjs";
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

export function mixColor(a, b, amount) {
  const t = Math.max(0, Math.min(1, amount));
  const mix = i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return "#" + [1, 3, 5].map(i => mix(i).toString(16).padStart(2, "0")).join("");
}

// Geometry is cached by bounded appearance states, independent of resident
// ID and random simulation state. Limit memory even in long-lived tanks.
const artCache = new Map();
const MAX_ART_CACHE = 384;
export function fishArt(fish, motion = {}, now = null) {
  const stage = stageOf(fish), genes = normalizeGenes(fish.genes, fish.id);
  const wave = Math.sin(motion.tail ?? motion.phase ?? fish.id);
  const pose = wave > 0.35 ? 1 : wave < -0.35 ? -1 : 0;
  const turning = (motion.turn || 0) > 0.65;
  const fry = Number.isFinite(now) && isFry(fish, now);
  const key = [fish.species, stage, genes.size, genes.fins, genes.pattern, pose, turning, fry].join(":");
  let shape = artCache.get(key);
  if (!shape) {
    shape = sculptFish(fish.species, stage, genes, pose, turning, fry);
    Object.freeze(shape.lines);
    for (const row of shape.materials) Object.freeze(row);
    Object.freeze(shape.materials);
    Object.freeze(shape);
    if (artCache.size >= MAX_ART_CACHE) artCache.delete(artCache.keys().next().value);
    artCache.set(key, shape);
  }
  return { ...shape, pattern: genes.pattern, color: SPECIES[fish.species].colors[fish.color] };
}

const ACCENTS = {
  neon: "#fa686d", endler: "#ffac45", gourami: "#f1aa64",
  guppy: "#efc77e", betta: "#ca9ce8", cory: "#e3c49a",
  shrimp: "#ffa69b", amano: "#d6e0c1", kuhli: "#e5ae68",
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

export function rockArt(seed) {
  const width = 7 + Math.floor(seed * 7);
  const height = 3 + Math.floor(artHash(seed * 83) * 4);
  const rows = [];
  const offset = artHash(seed * 43) > 0.5 ? 1 : -1;
  for (let y = 0; y < height; y++) {
    const half = Math.max(1, Math.round((width - 1) / 2 * Math.sqrt((y + 0.6) / height)));
    const center = Math.floor(width / 2) + (y < height / 2 ? offset : 0);
    const left = Math.max(0, center - half), right = Math.min(width - 1, center + half);
    const row = Array(width).fill(" ");
    row[left] = y === height - 1 ? "_" : "/";
    row[right] = y === height - 1 ? "_" : "\\";
    for (let x = left + 1; x < right; x++) {
      const rand = artHash(seed * 187 + x * 17 + y * 91);
      row[x] = y === height - 1 ? "_" : rand > 0.7 ? ";" : rand > 0.48 ? ":" : rand > 0.34 ? "." : " ";
    }
    rows.push(row.join(""));
  }
  return rows;
}

export function woodArt(seed) {
  const width = 15 + Math.floor(seed * 5), height = 6 + Math.floor(artHash(seed * 311) * 3);
  const grid = Array.from({ length: height }, () => Array(width).fill(" "));
  const mark = (x, y, char) => { if (x >= 0 && x < width && y >= 0 && y < height) grid[y][x] = char; };
  function branch(x0, y0, x1, y1, thick = false) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    let px = x0, py = y0;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + (x1 - x0) * i / steps), y = Math.round(y0 + (y1 - y0) * i / steps);
      const dx = x - px, dy = y - py;
      const char = dx && dy ? (dx * dy > 0 ? "\\" : "/") : dy ? "|" : "_";
      mark(x, y, i === steps && !thick ? "'" : char);
      if (thick) { mark(x, y + 1, ":"); mark(x + 1, y + 1, "."); }
      px = x; py = y;
    }
  }
  const ridge = Math.floor(width * 0.56), fork = Math.max(2, height - 4);
  branch(0, height - 2, ridge, fork, true);
  branch(ridge, fork, width - 2, height - 2, true);
  branch(Math.floor(width * 0.39), fork + 1, 2 + Math.floor(seed * 3), 0);
  branch(ridge, fork, width - 3, 0);
  branch(ridge + 2, fork + 1, width - 1, height - 4);
  branch(Math.floor(width * 0.37), height - 2, 1, height - 1);
  mark(Math.floor(width * 0.30), height - 2, "/");
  return grid.map(row => row.join(""));
}

export function substrateAt(x, cols, rows, seed) {
  const nx = x / Math.max(1, cols - 1);
  const wave = Math.sin(nx * Math.PI * 3.2 + seed) * 0.7 + Math.sin(nx * Math.PI * 6.4 + seed * 0.33) * 0.35;
  return rows - 3 - Math.max(0, Math.round(wave + 0.35));
}

export function caveArt(seed) {
  const width = 11 + Math.floor(seed * 4);
  const top = "  " + "_".repeat(width - 4);
  const arch = " /" + ":".repeat(width - 4) + "\\";
  return [top, arch, "/::" + "_".repeat(width - 6) + "::\\",
    "|:/" + " ".repeat(width - 6) + "\\:|", "/_/" + " ".repeat(width - 6) + "\\_\\"];
}

export function monochromeColor(color) {
  const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
  const luma = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722).toString(16).padStart(2, "0");
  return "#" + luma.repeat(3);
}
