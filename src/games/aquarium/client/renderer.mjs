import { PLANTS, DECOR, SPECIES, HOUR } from "../species.mjs";
import { clamp, quality } from "../model.mjs";
import { aquariumLight } from "../daylight.mjs";
import { fishArt, fishColors, rockArt, woodArt, caveArt, substrateAt, sedimentMarks, algaeDeposit, mixColor, monochromeColor } from "./art.mjs";

import { currentAt } from "./flow.mjs";

const MIRROR = { "<": ">", ">": "<", "[": "]", "]": "[", "(": ")", ")": "(", "{": "}", "}": "{", "/": "\\", "\\": "/", "'": "'" };
const SAND = ".,:;_";
const DIM_LEAF = "#385941";
const DARK_LEAF = "#294735";
const WATER_FOAM = "#43635d";
const WASTE_BROWN = "#d39a68";
const WASTE_DARK = "#a47652";

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function mirrorLine(line) {
  return [...line].reverse().map(c => MIRROR[c] || c).join("");
}

export class AsciiTank {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cells = [];
    this.fontFamily = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace';
    this.cols = 0;
    this.rows = 0;
    this.hits = [];
  }

  resize() {
    if (!this.ctx) return false;
    const width = Math.round(this.canvas.clientWidth);
    const height = Math.round(this.canvas.clientHeight);
    if (!width || !height) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.width === width && this.height === height && this.dpr === dpr) return false;
    this.width = width; this.height = height; this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fontSize = Math.round(clamp(width / 76, 11, 15));
    this.ctx.font = this.fontSize + "px " + this.fontFamily;
    this.cellW = this.ctx.measureText("M").width;
    this.cellH = Math.round(this.fontSize * 1.16);
    this.cols = Math.max(1, Math.floor(width / this.cellW) - 2);
    this.rows = Math.max(1, Math.floor(height / this.cellH) - 1);
    this.left = (width - this.cols * this.cellW) / 2;
    this.top = (height - this.rows * this.cellH) / 2;
    this.cells = new Array(this.cols * this.rows);
    // Fine glyphs share exactly the same physical tank as the coarse scenery.
    // Fine rows are slightly tighter, preserving smooth curved surfaces.
    // A mobile font floor keeps single characters distinguishable.
    this.detailFontSize = Math.max(4.8, 5.7 / dpr, this.fontSize / 2.7);
    const density = this.fontSize / this.detailFontSize;
    this.detailCols = Math.max(1, Math.floor(this.cols * density));
    this.detailRows = Math.max(1, Math.floor(this.rows * density * 1.13));
    this.detailScaleX = this.detailCols / this.cols;
    this.detailScaleY = this.detailRows / this.rows;
    this.detailCellW = this.cols * this.cellW / this.detailCols;
    this.detailCellH = this.rows * this.cellH / this.detailRows;
    this.detailCells = new Array(this.detailCols * this.detailRows);
    this.detailCoverage = new Uint8Array(this.cells.length);
    this.protectedCoarse = new Uint8Array(this.cells.length);
    this.detailToCoarse = new Int32Array(this.detailCells.length);
    this.coarseDetails = Array.from({ length: this.cells.length }, () => []);
    for (let dy = 0; dy < this.detailRows; dy++) for (let dx = 0; dx < this.detailCols; dx++) {
      const index = dy * this.detailCols + dx;
      const coarse = Math.floor((dy + 0.5) / this.detailScaleY) * this.cols + Math.floor((dx + 0.5) / this.detailScaleX);
      this.detailToCoarse[index] = coarse;
      this.coarseDetails[coarse].push(index);
    }
    return true;
  }

  put(x, y, text, color) {
    x = Math.round(x); y = Math.round(y);
    if (y < 0 || y >= this.rows) return;
    for (const char of text) {
      if (char !== " " && x >= 0 && x < this.cols) {
        const index = y * this.cols + x;
        if (!this.respectFish || !this.protectedCoarse[index]) {
          if (this.detailCoverage[index]) {
            for (const fine of this.coarseDetails[index]) this.detailCells[fine] = undefined;
            this.detailCoverage[index] = 0;
            this.protectedCoarse[index] = 0;
          }
          this.cells[index] = { char, color };
        }
      }
      x++;
    }
  }

  sprite(x, y, lines, color, flip = false) {
    const width = Math.max(...lines.map(line => line.length));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].padEnd(width, " ");
      this.put(x, y + i, flip ? mirrorLine(line) : line, color);
    }
  }

  putDetail(x, y, char, color, protect = false) {
    if (char === " " || x < 0 || x >= this.detailCols || y < 0 || y >= this.detailRows) return;
    const index = y * this.detailCols + x;
    const coarse = this.detailToCoarse[index];
    this.cells[coarse] = undefined;
    if (!this.detailCells[index]) this.detailCoverage[coarse]++;
    this.detailCells[index] = { char, color };
    if (protect) this.protectedCoarse[coarse] = 1;
  }

  detailSprite(x, y, art, color, flip, fish, protect) {
    const palette = fishColors(fish, color);
    for (let i = 0; i < art.height; i++) {
      const line = art.lines[i].padEnd(art.width, " ");
      const display = flip ? mirrorLine(line) : line;
      for (let j = 0; j < display.length; j++) {
        if (display[j] === " ") continue;
        const sourceX = flip ? art.width - j - 1 : j;
        this.putDetail(x + j, y + i, display[j],
          palette(art.materials[i][sourceX]), protect);
      }
    }
  }

  beginCleanWave(time) { this.cleanStarted = time; }

  plant(plant, time) {
    const x = Math.round(plant.x * (this.cols - 1));
    const def = { ...PLANTS[plant.species], color: mixColor(PLANTS[plant.species].color, "#89764b", Math.round((100 - (plant.vitality ?? 100)) / 20) * 0.2) };
    const growth = plant.growth;
    const base = this.ground(x) - 1;
    const phase = plant.seed * 9;
    const flow = currentAt(plant.x, 0.5, time).x * 60;
    if (plant.species === "grass") {
      const count = Math.ceil(2 + growth * 5);
      for (let i = 0; i < count; i++) {
        const height = Math.ceil(1 + growth * (2 + hash(i + phase) * 3));
        const offset = i - Math.floor(count / 2);
        for (let k = 0; k < height; k++) {
          const sway = Math.round((Math.sin(time * 0.75 + phase + i * 0.5 + k * 0.31) + flow) * k / 4);
          this.put(x + offset + sway, base - k, k === height - 1 ? (offset % 2 ? "/" : "\\") : "|", k > 0 ? def.color : DIM_LEAF);
        }
      }
    } else if (plant.species === "vallisneria") {
      const blades = Math.ceil(2 + growth * 4);
      for (let j = 0; j < blades; j++) {
        const height = Math.max(3, Math.round((0.17 + growth * 0.36) * this.rows * (0.65 + hash(j + phase) * 0.55)));
        const offset = (j - (blades - 1) / 2) * 0.9;
        let prev = x + offset;
        for (let k = 0; k < height; k++) {
          const bend = ((Math.sin(time * 0.65 + k * 0.24 + phase + j * 0.43) + flow) * k * 0.12 + offset * k * 0.19);
          const pos = Math.round(x + offset + bend);
          this.put(pos, base - k, k === height - 1 ? "'" : pos > prev + 0.2 ? "/" : pos < prev - 0.2 ? "\\" : "|", j % 2 ? def.color : DIM_LEAF);
          prev = pos;
        }
      }
    } else if (plant.species === "anubias") {
      const h = Math.round(2 + growth * 4);
      for (let i = 0; i < h; i++) this.put(x, base - i, "|", DIM_LEAF);
      this.put(x - 3, base - h, "(==)", def.color);
      this.put(x + 1, base - h + 1, "(==)", def.color);
      if (growth > 0.40) {
        this.put(x - 4, base - h + 2, "(=)/", def.color);
        this.put(x + 1, base - h + 3, "\\(=)", def.color);
      }
      if (growth > 0.78) this.put(x - 2, base - h - 2, "(_)", def.color);
    } else if (plant.species === "moss") {
      const radius = Math.round(2 + growth * 5);
      for (let i = -radius; i <= radius; i++) {
        const h = 1 + Math.floor((1 - Math.abs(i) / (radius + 1)) * growth * 3 + hash(i + phase) * 1.5);
        for (let j = 0; j < h; j++) {
          this.put(x + i, base - j, ["*", ";", ":", ","][Math.floor(hash(i * 19 + j * 7 + phase) * 4)], j ? def.color : DIM_LEAF);
        }
      }
    } else if (["ludwigia", "rotala", "fern"].includes(plant.species)) {
      const fern = plant.species === "fern";
      const stems = Math.round(2 + growth * 3);
      for (let j = 0; j < stems; j++) {
        const offset = j - (stems - 1) / 2;
        const height = Math.max(3, Math.round(this.rows * (0.10 + growth * (fern ? 0.26 : 0.48)) * (0.65 + hash(j + phase) * 0.45)));
        for (let k = 0; k < height; k++) {
          const bend = Math.round((Math.sin(time * 0.56 + phase + k * 0.28) + flow) * k / 5 + offset * k * 0.3);
          const px = Math.round(x + offset + bend);
          this.put(px, base - k, k === height - 1 ? "'" : "|", DIM_LEAF);
          if (k % 2 === j % 2 && k > 0) {
            const leaf = fern ? (k < height * 0.65 ? "<==" : "<=") : plant.species === "rotala" ? "-<" : "(<";
            this.put(px - leaf.length, base - k, leaf, def.color);
            this.put(px + 1, base - k - 1, fern ? "=>" : plant.species === "rotala" ? ">-" : ">)", def.color);
          }
        }
      }
    } else if (plant.species === "lily") {
      const sway = Math.round(flow + Math.sin(time * 0.3 + phase));
      this.put(x - 4 + sway, 1, "((___))", def.color);
      if (growth > 0.70) this.put(x - 1 + sway, 0, "\\*/", "#dba3b0");
      for (let k = 2; k < base; k++) this.put(x + Math.round(sway * (1 - k / base) + Math.sin(k * 0.3 + phase) * 1.2), k, "|", DARK_LEAF);
    } else {
      const sway = Math.round(Math.sin(time * 0.28 + phase) * 1.2 + currentAt(plant.x, 0.1, time).x * 50);
      const count = Math.ceil(1 + growth * (plant.species === "frogbit" ? 3 : 5));
      for (let i = 0; i < count; i++) {
        const px = x + sway + (i - Math.floor(count / 2)) * (plant.species === "frogbit" ? 4 : 2);
        this.put(px, 1, plant.species === "frogbit" ? "(oo)" : "o.", def.color);
        if (plant.species === "frogbit") {
          const length = Math.ceil(2 + growth * (2 + hash(i + phase) * 5));
          for (let j = 0; j < length; j++) {
            const bend = Math.round((Math.sin(time * 0.45 + phase + j * 0.27) + flow) * j / 6);
            this.put(px + 1 + bend, j + 2, j === length - 1 ? "'" : "|", j > 2 ? DARK_LEAF : DIM_LEAF);
          }
        }
      }
    }
  }

  ground(x) {
    return substrateAt(x, this.cols, this.rows, this.terrainSeed || 0);
  }

  decor(item, algae = 0) {
    const x = Math.round(item.x * (this.cols - 1));
    const art = item.species === "rock" ? rockArt(item.seed) : item.species === "cave" ? caveArt(item.seed) : woodArt(item.seed);
    const width = Math.max(...art.map(line => line.length));
    this.sprite(x - Math.floor(width / 2), this.ground(x) - art.length + 1,
      art, mixColor(DECOR[item.species].color, "#697d43", algae / 145), item.seed > 0.5);
    const y = this.ground(x) - art.length;
    if (algae > 18) for (let i = -Math.floor(width / 2); i < width / 2; i++) {
      if (hash(item.seed * 91 + i * 7) < (algae - 18) / 110) this.put(x + i, y + Math.round(Math.abs(i) / 3), ";", "#73904e");
    }
  }

  draw(state, motion, selectedId = null, placement = false, now = Date.now()) {
    this.resize();
    if (!this.ctx || !this.cols || !this.rows) return;
    this.cells.fill(undefined);
    this.detailCells.fill(undefined);
    this.detailCoverage.fill(0);
    this.protectedCoarse.fill(0);
    this.respectFish = false;
    this.hits = [];
    const t = motion.elapsed;
    const water = quality(state);
    const light = aquariumLight(state, now);
    const haze = clamp((100 - water) / 125 + (state.ecology.glass || 0) / 160, 0, 0.85);
    const illumination = light.level * (1 - haze * 0.36);
    this.terrainSeed = (Math.floor(state.createdAt / 1000) % 101) / 11;
    const ctx = this.ctx;
    const gradient = ctx.createLinearGradient(0, 0, 0, this.height);
    const tint = state.monochrome ? monochromeColor : color => color;
    const twilight = light.phase === "Dawn" || light.phase === "Dusk";
    gradient.addColorStop(0, tint(mixColor(mixColor("#091323", twilight ? "#29382e" : "#123032", illumination), "#334324", haze * 0.85)));
    gradient.addColorStop(0.55, tint(mixColor(mixColor("#060b14", "#0b1d1e", illumination), "#263519", haze)));
    gradient.addColorStop(1, tint(mixColor(mixColor("#05080d", "#101b18", illumination), "#29321a", haze)));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.width, this.height);

    // Dim, slow drifting water particles; keep empty water genuinely empty.
    for (let i = 0; i < Math.floor(this.cols * this.rows * (1 / 47 + haze * 0.08)); i++) {
      const x = Math.floor((hash(i + 102) * this.cols + Math.sin(t * 0.13 + i) * 1.7 + this.cols) % this.cols);
      const y = Math.floor(hash(i + 500) * Math.max(1, this.rows - 5)) + 2;
      this.put(x, y, i % 5 === 0 ? "'" : ".", mixColor(i % 5 === 0 ? "#2c5054" : "#193438", "#5b683b", haze));
    }

    // Dithered shafts of daylight, drawn behind all living objects.
    if (illumination > 0.35) {
      for (let y = 2; y < this.rows * 0.72; y++) {
        for (let x = 0; x < this.cols; x++) {
          const ray = Math.sin((x - y * 0.65) * 0.25 + Math.sin(t * 0.1) * 0.45);
          if (ray > 0.84 && hash(x * 91 + y * 31) < (1 - y / this.rows) * 0.20) this.put(x, y, ".", "#294b49");
        }
      }
    }
    for (let x = 0; x < this.cols; x++) {
      const chr = Math.sin(x * 0.59 + t * 0.8) > 0.34 ? "~" : "-";
      this.put(x, 0, chr, WATER_FOAM);
      const ground = this.ground(x);
      for (let y = ground; y < this.rows; y++) {
        const hue = y === ground ? "#8f8165" : y === ground + 1 ? "#6a624e" : "#433e32";
        this.put(x, y, SAND[Math.floor(hash(x + 21 + y * 31) * SAND.length)], hue);
      }
      if (hash(x + 99) > 0.55) this.put(x, ground - 1, ".", "#555245");
    }
    // Sediment is reconstructed from the saved detritus pool, not from a
    // running particle counter. Dirt stays in place as it accumulates, shrinks
    // when cleaned or grazed, and remains visible after an offline reload.
    const detritus = clamp(state.ecology.detritus, 0, 100);
    for (let x = 0; x < this.cols; x++) {
      const ground = this.ground(x);
      if (motion.isGrazed("detritus", x / Math.max(1, this.cols - 1))) continue;
      const marks = sedimentMarks(x, detritus, this.terrainSeed);
      if (marks.top) this.put(x, ground, marks.top, WASTE_BROWN);
      if (marks.buried) this.put(x, ground + 1, marks.buried, WASTE_DARK);
      if (marks.above) this.put(x, ground - 1, marks.above, WASTE_BROWN);
    }
    for (const particle of motion.waste) {
      const x = Math.round(particle.x * (this.cols - 1));
      const y = Math.min(this.ground(x) - 1, Math.round(particle.y * (this.rows - 1)));
      // Food is bright gold; its decayed crumbs and fish waste are brown.
      // Plants, decorations, and fish are drawn on top, not obscured by it.
      const color = particle.resting > 0 ? WASTE_DARK : WASTE_BROWN;
      this.put(x, y, particle.kind === "food" ? "," : particle.seed % 3 === 0 ? ":" : ";", color);
    }
    for (const item of state.decor) this.decor(item, state.ecology.algae);
    for (const plant of state.plants) if (plant.seed < 0.78 || PLANTS[plant.species].layer === "surface") this.plant(plant, t);
    const algae = state.ecology.algae;
    // Stable little deposits grow denser as the underlying pools accumulate.
    // Preserve plant/fish outlines; deposits live on the substrate.
    for (let x = 0; x < this.cols; x++) {
      const ground = this.ground(x);
      if (motion.isGrazed("algae", x / Math.max(1, this.cols - 1))) continue;
      const chance = hash(x * 1.21 + this.terrainSeed * 317);
      const mark = algaeDeposit(x, algae, this.terrainSeed);
      if (mark) {
        this.put(x, ground, mark, "#769c52");
        if (algae > 55 && chance < (algae - 55) / 100 && !this.cells[(ground - 1) * this.cols + x]) {
          this.put(x, ground - 1, "'", "#649344");
        }
      }
    }

    for (let i = 0; i < 17; i++) {
      const progress = (hash(i + 10) + t * (0.028 + hash(i + 40) * 0.025)) % 1;
      const x = (i % 2 ? 0.06 : 0.92) * this.cols + Math.sin(progress * 10 + i) * 1.6;
      const y = Math.round((1 - progress) * (this.rows - 5) + 2);
      this.put(x, y, progress > 0.65 ? "o" : progress > 0.32 ? "." : "'", "#507b7d");
    }

    for (const [id, pellet] of motion.food) {
      this.put(pellet.x * (this.cols - 1), pellet.y * (this.rows - 1), id % 2 ? "*" : "+", "#f6c07a");
    }

    // Avoid overlapping glyph silhouettes when fish pass one another on the
    // narrow mobile grid. The bounded presentation offset leaves simulation
    // positions unchanged, and hit testing follows the displayed sprite.
    for (const body of state.carcasses) {
      const x = Math.round(body.x * (this.cols - 1));
      const bottom = this.ground(x) - 1, start = clamp(Math.round((body.y ?? 0.6) * this.rows), 2, bottom);
      const y = Math.round(start + (bottom - start) * clamp((now - body.deathAt) / HOUR));
      const color = mixColor("#333e36", "#a39c85", Math.min(1, body.mass / (3 + SPECIES[body.species].load * 2)));
      const line = body.mass > 1.7 ? "><==x>" : "..:";
      const display = body.dir < 0 ? mirrorLine(line) : line;
      const dx = Math.round(x * this.detailScaleX - line.length / 2);
      const dy = Math.round(y * this.detailScaleY);
      for (let j = 0; j < display.length; j++) this.putDetail(dx + j, dy, display[j], color);
    }
    for (const brood of state.broods) {
      if (brood.kind !== "eggs") continue;
      const x = Math.round(brood.x * (this.cols - 1)), y = Math.min(this.ground(x) - 1, Math.round(brood.y * this.rows));
      this.put(x - 1, y, "ooo".slice(0, brood.count + 1), "#d3c58e");
    }
    const occupied = [];
    const sx = this.detailScaleX, sy = this.detailScaleY;
    const ordered = [...state.fish].sort((a, b) => (a.id === selectedId) - (b.id === selectedId) || (motion.fish.get(a.id)?.z ?? 0.5) - (motion.fish.get(b.id)?.z ?? 0.5));
    const top = Math.ceil(2 * sy);
    const bottomAt = (x, w) => Math.floor(Math.min(this.ground(x / sx), this.ground((x + w / 2) / sx), this.ground((x + w - 1) / sx)) * sy);
    const fitSprite = (x, y, w, h) => {
      const overlap = (px, py) => occupied.reduce((sum, r) => sum +
        Math.max(0, Math.min(px + w + 1, r.x + r.w + 1) - Math.max(px, r.x)) *
        Math.max(0, Math.min(py + h, r.y + r.h) - Math.max(py, r.y)), 0);
      const bounded = (dx, dy) => {
        const px = clamp(x + dx, 0, Math.max(0, this.detailCols - w));
        return { x: px, y: clamp(y + dy, top, Math.max(top, bottomAt(px, w) - h)) };
      };
      let best = bounded(0, 0), score = overlap(best.x, best.y);
      if (score === 0) return best;
      for (let d = 1; d <= Math.ceil(4 * Math.max(sx, sy)); d++) {
        for (const [dx, dy] of [[0, -d], [0, d], [-d, 0], [d, 0], [-d, -d], [d, -d], [-d, d], [d, d]]) {
          const p = bounded(dx, dy), next = overlap(p.x, p.y);
          if (next === 0) return p;
          if (next < score) { best = p; score = next; }
        }
      }
      return best;
    };
    for (const f of ordered) {
      const pos = motion.fish.get(f.id);
      if (!pos) continue;
      const art = fishArt(f, pos, now);
      const { width, height } = art;
      const baseX = Math.round(pos.x * (this.detailCols - 1) - width / 2);
      const baseY = Math.round(pos.y * (this.detailRows - 1) - height / 2);
      const { x, y } = fitSprite(baseX, baseY, width, height);
      occupied.push({ x, y, w: width, h: height });
      const baseColor = f.rare === "golden" ? "#e3c576" : f.rare === "albino" ? "#e4d5c5" : art.color;
      const faded = mixColor(baseColor, "#777e6b", Math.round((100 - f.health) / 10) * 0.085);
      const color = mixColor(faded, "#305758", Math.round((1 - (pos.z ?? 0.5)) * 5) * 0.06 + haze * 0.22);
      const protect = f.id === selectedId || (pos.z ?? 0.5) >= 0.58;
      if (f.id === selectedId) {
        this.putDetail(x - 1, y + Math.floor(height / 2), "[", "#f9d6a3", true);
        this.putDetail(x + width, y + Math.floor(height / 2), "]", "#f9d6a3", true);
      }
      this.detailSprite(x, y, art, color, pos.dir < 0, f, protect);
      if (state.broods.some(b => b.kind === "carried" && b.motherId === f.id)) {
        const bx = x + Math.floor(width / 2);
        if (y + height < bottomAt(x, width)) for (let j = 0; j < 2; j++) this.putDetail(bx + j, y + height, "o", "#d3c58e", protect);
      }
      // Touch targets remain in the original coordinate system, with padding.
      const hx = Math.max(-1, x / sx - 0.75), hy = Math.max(0, y / sy - 0.75);
      this.hits.push({ id: f.id, x: hx, y: hy,
        w: Math.min(this.cols + 1, (x + width) / sx + 0.75) - hx,
        h: Math.min(this.rows, (y + height) / sy + 0.75) - hy });
    }

    // Coarse foreground glyphs mask distant detail cells, never near fish.
    this.respectFish = true;
    for (const plant of state.plants) if (plant.seed >= 0.78 && PLANTS[plant.species].layer === "bottom") this.plant(plant, t);

    // A stable, patchy ASCII film forms on the glass rather than replacing
    // every glyph. Selected fish and the cleaning wave stay legible.
    const glass = state.ecology.glass || 0;
    if (glass > 9) for (let y = 1; y < this.rows - 2; y++) {
      for (let x = 0; x < this.cols; x++) {
        const edge = 1 - Math.min(x, this.cols - x - 1) / Math.max(1, this.cols / 2);
        const patch = Math.sin(x * 0.20 + Math.cos(y * 0.31) * 2) * Math.cos(y * 0.32 + x * 0.06);
        const density = (glass - 9) / 100 * (0.12 + edge * 0.22 + Math.max(0, patch) * 0.28);
        if (hash(x * 73 + y * 251) >= density) continue;
        const index = y * this.cols + x;
        if ((this.cells[index] || this.detailCoverage[index]) && (this.protectedCoarse[index] || glass < 55)) continue;
        this.put(x, y, glass > 62 && patch > 0.5 ? ";" : ".", mixColor("#34492b", "#6b8540", glass / 130));
      }
    }
    this.respectFish = false;
    if (Number.isFinite(this.cleanStarted)) {
      const progress = (t - this.cleanStarted) / 1.15;
      if (progress >= 0 && progress < 1) {
        const row = Math.round(progress * (this.rows - 2));
        for (let x = 0; x < this.cols; x += 2) this.put(x, row + Math.round(Math.sin(x * 0.32 + progress * 6)), "~", "#8cc4b7");
      }
    }

    ctx.textBaseline = "middle";
    const paint = (cells, cols, cellW, cellH, font, brightness, weight = 400) => {
      ctx.font = weight + " " + font + "px " + this.fontFamily;
      ctx.textAlign = "center";
      const groups = new Map();
      for (let index = 0; index < cells.length; index++) {
        const cell = cells[index];
        if (!cell) continue;
        if (!groups.has(cell.color)) groups.set(cell.color, []);
        groups.get(cell.color).push([index, cell.char]);
      }
      for (const [color, items] of groups) {
        ctx.fillStyle = tint(mixColor("#152032", color, brightness));
        for (const [index, char] of items) {
          ctx.fillText(char, this.left + (index % cols + 0.5) * cellW, this.top + (Math.floor(index / cols) + 0.5) * cellH);
        }
      }
    };
    paint(this.cells, this.cols, this.cellW, this.cellH, this.fontSize, 0.52 + illumination * 0.48);
    // Fish retain readable highlights at night without brightening the scenery.
    paint(this.detailCells, this.detailCols, this.detailCellW, this.detailCellH, this.detailFontSize, 0.90 + illumination * 0.10, 600);
  }

  coordinates(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / Math.max(rect.width, 1)),
      y: clamp((event.clientY - rect.top) / Math.max(rect.height, 1)),
      col: (event.clientX - rect.left - this.left) / this.cellW,
      row: (event.clientY - rect.top - this.top) / this.cellH,
    };
  }

  hit(event) {
    const { col, row } = this.coordinates(event);
    return [...this.hits].reverse().find(h => col >= h.x && col <= h.x + h.w && row >= h.y && row <= h.y + h.h)?.id ?? null;
  }
}
