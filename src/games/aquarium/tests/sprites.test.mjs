import test from "node:test";
import assert from "node:assert/strict";
import { SPECIES, HOUR } from "../species.mjs";
import { createAquarium, addFish } from "../model.mjs";
import { CREATURE_FORMS, VOLUME_MATERIALS, VOLUME_LEVELS } from "../client/fish-sprites.mjs";
import { fishArt, fishColors } from "../client/art.mjs";
import { AsciiTank } from "../client/renderer.mjs";
import { TankMotion } from "../client/motion.mjs";

const now = 1760000000000;
const resident = (species, fraction = 1, genes = { size: 1, fins: 1, pattern: 0 }) => ({
  id: 1, species, genes, color: 0, generation: 1, bornAt: now - 72 * HOUR,
  growthHours: SPECIES[species].matureDays * 24 * fraction,
});
const glyphs = art => art.lines.join("").replace(/ /g, "");
const neutral = { tail: 0, turn: 0 };
function canvas(w, h) {
  const calls = [];
  const ctx = {
    measureText: () => ({ width: 7 }),
    setTransform() {}, createLinearGradient: () => ({ addColorStop() {} }), fillRect() {},
    fillText(char, x, y) {
      assert.match(char, /^[ -~]$/);
      assert.ok(x >= 0 && x <= w && y >= 0 && y <= h);
      calls.push({ char, x, y, font: this.font, color: this.fillStyle });
    },
  };
  return { calls, clientWidth: w, clientHeight: h, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }) };
}

test("all species have three distinct, progressively larger sculpted ASCII forms", () => {
  assert.deepEqual(Object.keys(CREATURE_FORMS).sort(), Object.keys(SPECIES).sort());
  const unique = new Set();
  for (const species of Object.keys(SPECIES)) {
    const stages = [0, 0.5, 1].map(age => fishArt(resident(species, age), neutral));
    for (const art of stages) {
      assert.ok(art.lines.every(line => /^[ -~]*$/.test(line)), species);
      assert.equal(art.height, art.lines.length);
      assert.equal(art.width, Math.max(...art.lines.map(line => line.length)));
      assert.equal(glyphs(art).split("o").length - 1, species === "clam" ? 0 : 1, species);
      unique.add(art.lines.join("\n"));
    }
    for (let stage = 1; stage < stages.length; stage++) {
      assert.ok(stages[stage].width > stages[stage - 1].width, species);
      assert.ok(glyphs(stages[stage]).length > glyphs(stages[stage - 1]).length, species);
    }
  }
  assert.equal(unique.size, Object.keys(SPECIES).length*3);
});

test("all genetic and motion variants preserve ASCII, the eye and bounded sprite geometry", () => {
  for (const species of Object.keys(SPECIES)) {
    for (const age of [0, 0.5, 1]) for (const size of [0, 1, 2]) for (const fins of [0, 1, 2]) {
      const f = resident(species, age, { size, fins, pattern: 1 });
      for (const tail of [-1, 0, 1]) for (const turn of [0, 1]) {
        const art = fishArt(f, { tail, turn });
        assert.ok(art.width >= 3 && art.width <= 58, species);
        assert.ok(art.height >= 1 && art.height <= 33, species);
        assert.ok(art.lines.every(line => /^[ -~]*$/.test(line)), species);
        assert.equal(glyphs(art).split("o").length - 1, species === "clam" ? 0 : 1, species);
      }
    }
  }
  const f = resident("betta");
  assert.notDeepEqual(fishArt(f, { tail: -1 }).lines, fishArt(f, { tail: 1 }).lines);
  assert.ok(fishArt(f, { turn: 1, tail: 0 }).width < fishArt(f, neutral).width);
  assert.ok(fishArt({ ...f, genes: { ...f.genes, fins: 2 } }, neutral).width > fishArt(f, neutral).width);
  const fry = { ...resident("neon", 0), generation: 2, bornAt: now };
  assert.ok(fishArt(fry, neutral, now).width < fishArt(fry, neutral, now + 8 * HOUR).width);
});

test("native markings distinguish species and are retained with inherited patterns", () => {
  const material = index => VOLUME_MATERIALS[Math.floor(index / VOLUME_LEVELS)];
  for (const pattern of [0, 1, 2]) {
    const f = resident("neon", 1, { size: 1, fins: 1, pattern });
    const art = fishArt(f, neutral), palette = fishColors(f, art.color);
    const cells = art.lines.flatMap((row,y) => [...row].flatMap((c,x) => c===" "?[]:[art.materials[y][x]]));
    const names = new Set(cells.map(material));
    assert.ok(names.has("accent") && names.has("stripe") && names.has("eye"));
    assert.ok(new Set(cells.map(palette)).size > 10);
    assert.equal(palette(cells.find(i=>material(i)==="eye")), "#f8ebd6");
    assert.ok(cells.every(i=>i>=0&&i<VOLUME_MATERIALS.length*VOLUME_LEVELS));
    assert.ok(art.lines.every((line,y)=>line.length===art.materials[y].length));
  }
  const f = resident("betta");
  const a=fishArt(f,neutral), b=fishArt({...f,genes:{...f.genes,pattern:2}},neutral);
  assert.notDeepEqual(a.materials,b.materials);
});

test("volumetric body materials exhibit a range of light levels and use density glyphs", () => {
  for(const species of Object.keys(SPECIES)){
    const f=resident(species),art=fishArt(f,neutral);
    const glyphSet=new Set(glyphs(art));
    const codes=art.lines.flatMap((row,y)=>[...row].flatMap((c,x)=>c===" "?[]:[art.materials[y][x]]));
    assert.ok(glyphSet.size>=6,species);
    assert.ok(new Set(codes.map(i=>i%VOLUME_LEVELS)).size>=5,species);
    assert.ok(codes.length>40,species);
    assert.deepEqual(fishArt(f,neutral).materials,art.materials);
    assert.equal(fishArt(f,neutral).lines,art.lines,"reuses cached immutable geometry");
  }
});

test("detail layer paints dense fish, mirrors them and keeps coarse occlusion local", () => {
  globalThis.window = { devicePixelRatio: 2 };
  try {
    const r = new AsciiTank(canvas(374, 388));
    r.resize();
    assert.ok(r.detailCols >= r.cols * 2.2 && r.detailRows >= r.rows * 2.4);
    assert.ok(r.detailFontSize >= 4.8);
    assert.ok(Math.abs(r.detailCellW * r.detailCols - r.cellW * r.cols)<1e-8);
    const f = resident("neon"), art = fishArt(f, neutral);
    r.detailSprite(2, 4, art, art.color, false, f, true);
    const eye = r.detailCells.findIndex(cell => cell?.char === "o");
    const coarse = r.detailToCoarse[eye];
    const cx = coarse % r.cols, cy = Math.floor(coarse / r.cols);
    assert.equal(r.cells[coarse], undefined);
    r.respectFish = true;
    r.put(cx, cy, "|", "#ffffff");
    assert.equal(r.detailCells[eye].char, "o");
    r.respectFish = false;
    r.put(cx, cy, "~", "#ffffff");
    assert.equal(r.detailCells[eye], undefined);
    assert.equal(r.detailCoverage[coarse], 0);
    assert.equal(r.cells[coarse].char, "~");
    r.detailSprite(30, 4, art, art.color, true, f, false);
    const mirroredEye = r.detailCells.findIndex((cell, i) => cell?.char === "o" && i % r.detailCols >= 30);
    const originalX = eye % r.detailCols - 2;
    assert.equal(mirroredEye % r.detailCols, 30 + art.width - 1 - originalX);
  } finally { delete globalThis.window; }
});

test("mixed-resolution rendering is read-only, scales on resize, and selects the displayed creature", () => {
  globalThis.window = { devicePixelRatio: 2 };
  try {
    const s = createAquarium(now, 15);
    s.fish = [];
    for (const species of Object.keys(SPECIES)) {
      const f = addFish(s, species, now);
      f.growthHours = SPECIES[species].matureDays * 24;
    }
    const m = new TankMotion();
    m.sync(s);
    const snapshot = JSON.stringify(s);
    for (const [w, h] of [[304, 320], [374, 388], [1100, 495]]) {
      const c = canvas(w, h), r = new AsciiTank(c);
      r.resize(); m.setGrid(r.cols, r.rows, r.detailCols, r.detailRows);
      r.draw(s, m, s.fish.at(-1).id, false, now + 13 * HOUR);
      assert.equal(JSON.stringify(s), snapshot);
      assert.equal(r.hits.length, Object.keys(SPECIES).length);
      assert.ok(c.calls.some(call => call.font.startsWith("600 ")));
      assert.ok(c.calls.some(call => call.font.startsWith("400 ")));
      assert.ok(r.detailCells.filter(Boolean).length > 200);
      const hit = r.hits.at(-1);
      assert.equal(r.hit({ clientX: r.left + (hit.x + hit.w / 2) * r.cellW, clientY: r.top + (hit.y + hit.h / 2) * r.cellH }), hit.id);
      for (let i = 0; i < r.detailCells.length; i++) if (r.detailCells[i]) assert.equal(r.cells[r.detailToCoarse[i]], undefined);
    }
    const c = canvas(374, 388), r = new AsciiTank(c);
    r.resize(); const before = r.detailCols;
    c.clientWidth = 300;
    assert.ok(r.resize());
    assert.ok(r.detailCols < before);
    assert.equal(r.detailCells.length, r.detailCols * r.detailRows);
  } finally { delete globalThis.window; }
});
