import { SPECIES, stageOf } from "../species.mjs";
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

export function fishArt(fish, motion) {
  const stage = stageOf(fish);
  const genes = normalizeGenes(fish.genes, fish.id);
  const phase = Math.sin(motion.tail ?? motion.phase ?? fish.id);
  const turn = motion.turn || 0;
  const species = fish.species;
  let lines = SPECIES[species].sprites[stage].slice();
  const eyeRow = lines.findIndex(line => line.includes("o") || line.includes("@"));
  const center = Math.max(0, eyeRow);
  const extra = stage === 0 ? 0 : genes.size - 1;

  if (["guppy", "betta", "endler"].includes(species) && stage > 0) {
    // Independent body and fin geometry, with three tail-articulation poses.
    const betta = species === "betta", endler = species === "endler";
    const finWidth = Math.max(1, (betta ? 3 : endler ? 1 : 2) + genes.fins + (stage === 2 ? 1 : 0));
    const bodyWidth = Math.max(1, (stage === 2 ? 2 : 1) + extra);
    const tail = phase > 0.45 ? ")" : phase < -0.45 ? "}" : ">";
    const middleFin = betta ? ")" : endler ? ">" : "}";
    const mid = tail + middleFin.repeat(Math.max(0, finWidth - 1)) + "<" + (endler ? "#" : "=").repeat(bodyWidth) + "o>";
    const upper = phase > 0.35 ? "/".repeat(finWidth) : "\\".repeat(finWidth);
    const lower = phase < -0.35 ? "\\".repeat(finWidth) : "/".repeat(finWidth);
    lines = [upper + (betta ? " /--" : " /"), mid, lower + (betta ? " \\__" : " \\")];
    if (betta && stage === 2 && genes.fins >= 1) {
      // Betta's elongated dorsal/anal fins and flowing tail, unlike the
      // triangular fan of guppies and the tiny fork of Endlers.
      lines.unshift(" " + "~".repeat(Math.max(1, finWidth - 1)) + "  /");
      lines.push(" " + "~".repeat(Math.max(1, finWidth - 1)) + "  ~");
    }
  } else {
    const row = lines[center];
    if (stage > 0 && extra > 0) {
      lines[center] = row.replace(/([o@])/, (_, eye) => (species === "angelfish" ? "#" : species === "shrimp" ? "(" : species === "cory" || species === "snail" ? ":" : "=") + eye);
    } else if (stage > 0 && extra < 0) {
      lines[center] = row.replace(/([=#:(])\1(?=[o@])/, "$1");
    }
    if (species === "neon") {
      if (phase > 0.45) lines[center] = lines[center].replace(/^></, "}<");
      if (stage > 0) {
        lines.push("  " + "-".repeat(Math.max(1, lines[center].length - 3)));
        if (genes.fins === 2 && stage === 2) lines.unshift("  /");
      }
    } else if (species === "angelfish" || species === "cory") {
      if (stage === 2 && genes.fins === 0 && lines.length > 3) { lines.shift(); lines.pop(); }
      if (stage === 2 && genes.fins === 2) { lines.unshift("   /"); if (species === "angelfish") lines.push("   \\"); }
      if (phase > 0.45 && lines.length > 1) {
        lines[0] = lines[0].replace("/", "|");
        lines[lines.length - 1] = lines[lines.length - 1].replace("\\", "|");
      }
    } else if (species === "oto" && stage > 0) {
      lines = ["  /\\", (phase > 0.4 ? "}<" : "><") + ":".repeat(Math.max(1, 2 + extra)) + "o_", "   -"];
    } else if (species === "shrimp" || species === "amano") {
      if (phase > 0.2) lines[center] = lines[center].replace(/^~/, "-");
      if (lines.length > 1 && phase < 0) lines[lines.length - 1] = species === "amano" ? "  ,','," : genes.fins === 2 ? "  ''' " : "  '' ";
    } else if (species === "kuhli" && stage > 0) {
      const length = stage === 2 ? 9 + extra : 6;
      const rows = Array.from({ length: 3 }, () => Array(length + 2).fill(" "));
      for (let x = 0; x < length; x++) {
        const wave = Math.sin(x * 0.85 + (motion.tail ?? fish.id));
        const y = 1 + Math.round(wave * 0.75 * Math.min(1, (length - x - 1) / 2));
        rows[y][x] = x === 0 ? "~" : x % 2 ? ":" : "~";
        if (x > 0 && y !== 1 && x % 2 === 0) rows[1][x] = ".";
      }
      rows[1][length] = "o"; rows[1][length + 1] = ">";
      lines = rows.map(row => row.join(""));
    } else if (species === "gourami" && stage > 0) {
      const width = stage === 2 ? 4 + extra : 3;
      lines = ["  /" + "-".repeat(width) + "\\", (phase > 0 ? "}<" : "><") + "#".repeat(width) + "o>", "  \\" + "_".repeat(width) + "/", "    " + (phase > 0 ? "/ |" : "| \\")];
    } else if (species === "clam" && stage > 0) {
      lines = phase > 0 ? [" /^^\\", "(_||_)"] : ["  __", "(_||_)"];
    } else if (species === "snail" && stage > 0 && genes.fins === 2) {
      lines.unshift("  \\ /");
    }
  }

  // During a direction change, narrow the silhouette briefly as the tail
  // follows the body; the mirror operation handles the new heading.
  if (turn > 0.65 && species !== "snail" && species !== "clam") {
    lines = lines.map(line => line.length > 3 ? line.slice(1) : line);
  }
  return { lines, pattern: genes.pattern, color: SPECIES[species].colors[fish.color] };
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
