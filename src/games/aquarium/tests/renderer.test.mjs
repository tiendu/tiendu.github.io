import { depositOrganic } from "../nutrition.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createAquarium, addFish } from "../model.mjs";
import { SPECIES } from "../species.mjs";
import { grazeNaturally } from "../ecology.mjs";
import { TankMotion } from "../client/motion.mjs";
import { AsciiTank } from "../client/renderer.mjs";

function fakeCanvas(width, height) {
  const calls = [];
  const context = {
    setTransform() {},
    measureText() { return { width: 7 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    fillRect() {},
    fillText(char, x, y) {
      assert.equal(char.length, 1);
      assert.ok(Number.isFinite(x) && x >= 0 && x <= width);
      assert.ok(Number.isFinite(y) && y >= 0 && y <= height);
      calls.push(char);
    },
  };
  return {
    calls,
    clientWidth: width, clientHeight: height,
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  };
}

test("desktop and mobile tank render all creatures and expose hit testing", () => {
  globalThis.window = { devicePixelRatio: 2 };
  const now = 1760000000000;
  const state = createAquarium(now, 11);
  addFish(state, "angelfish", now);
  for (const fish of state.fish) fish.growthHours = SPECIES[fish.species].matureDays * 24;
  const motion = new TankMotion();
  motion.sync(state);
  for (const [width, height] of [[1100, 495], [304, 320], [374, 388]]) {
    const canvas = fakeCanvas(width, height);
    const renderer = new AsciiTank(canvas);
    renderer.draw(state, motion, state.fish[0].id);
    assert.ok(canvas.calls.length > 100);
    assert.equal(renderer.hits.length, state.fish.length);
    assert.equal(canvas.width, width * 2);
    assert.equal(canvas.height, height * 2);
    for (const hit of renderer.hits) {
      assert.ok(hit.x >= -1 && hit.y >= 0);
      assert.ok(hit.x + hit.w <= renderer.cols + 1);
      assert.ok(hit.y + hit.h <= renderer.rows + 1);
    }
    const h = renderer.hits.at(-1);
    const id = renderer.hit({
      clientX: renderer.left + (h.x + h.w / 2) * renderer.cellW,
      clientY: renderer.top + (h.y + h.h / 2) * renderer.cellH,
    });
    assert.equal(id, h.id);
  }
  delete globalThis.window;
});

test("canvas missing or hidden does not throw", () => {
  const state = createAquarium(1760000000000, 11);
  const motion = new TankMotion();
  const renderer = new AsciiTank({ clientWidth: 0, clientHeight: 0, getContext: () => null });
  assert.equal(renderer.resize(), false);
  assert.doesNotThrow(() => renderer.draw(state, motion));
});

test("fully stocked small monochrome tank renders all hits with all species, eggs and remains", () => {
  globalThis.window = { devicePixelRatio: 1 };
  const now = 1760000000000;
  const state = createAquarium(now, 19);
  const kinds = Object.keys(SPECIES);
  for (let i = 0; state.fish.length < 30; i++) addFish(state, kinds[i % kinds.length], now);
  for (const fish of state.fish) fish.growthHours = SPECIES[fish.species].matureDays * 24;
  state.monochrome = true;
  state.carcasses.push({ id: 999, species: "guppy", mass: 3, x: 0.5, dir: 1, deathAt: now });
  state.broods.push({ id: 1000, species: "neon", kind: "eggs", count: 2, x: 0.5, y: 0.7, motherId: -1 });
  const canvas = fakeCanvas(300, 315), renderer = new AsciiTank(canvas), motion = new TankMotion();
  renderer.resize();
  motion.setGrid(renderer.cols, renderer.rows);
  for (let i = 0; i < 30; i++) {
    motion.step(state, 0.05, now);
    renderer.draw(state, motion, state.fish.at(-1).id, false, now);
  }
  assert.equal(renderer.hits.length, 30);
  assert.ok(canvas.calls.length > 0);
  const last = renderer.hits.at(-1);
  assert.equal(renderer.hit({ clientX: renderer.left + (last.x + last.w / 2) * renderer.cellW, clientY: renderer.top + (last.y + last.h / 2) * renderer.cellH }), last.id);
  delete globalThis.window;
});

test("brown sediment reflects persisted detritus, survives reload, and visibly shrinks after cleaning", () => {
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const now = 1760000000000, s = createAquarium(now, 19);
    s.fish = []; s.plants = []; s.decor = []; s.ecology.algae = 0; s.ecology.glass = 0;
    const motion = new TankMotion();
    for (const [width, height] of [[1100, 495], [304, 320]]) {
      const renderer = new AsciiTank(fakeCanvas(width, height));
      const sediment = state => {
        renderer.draw(state, motion, null, false, now);
        return renderer.cells.map((cell, index) => cell && ["#d39a68", "#a47652"].includes(cell.color) ? index : -1).filter(i => i >= 0);
      };
      s.ecology.detritus = 0;
      assert.equal(sediment(s).length, 0);
      s.ecology.detritus = 80;
      const dirty = sediment(s);
      assert.ok(dirty.length > renderer.cols * 0.6);
      assert.deepEqual(sediment(JSON.parse(JSON.stringify(s))), dirty);
      s.ecology.detritus *= 0.32;
      const cleaned = sediment(s);
      assert.ok(cleaned.length < dirty.length);
      assert.ok(cleaned.every(index => dirty.includes(index)), "remaining sediment does not jump to new positions");
      s.ecology.detritus = 0;
      depositOrganic(s,{kind:"fish",mass:.2,x:.5,y:.3,createdAt:now});
      motion.sync(s,now);
      assert.ok(sediment(s).length > 0, "falling brown particles are drawn on the grid");
      s.deposits.length=0;motion.sync(s,now);
    }
  } finally { delete globalThis.window; }
});

test("a real detritus meal removes nearby brown glyphs without clearing the whole tank", () => {
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const now = 1760000000000, s = createAquarium(now, 19);
    s.fish = []; s.plants = []; s.decor = [];
    s.ecology.detritus = 90; s.ecology.algae = 0; s.ecology.glass = 0;
    const f = addFish(s, "shrimp", now);
    f.x = 0.5; f.y = 0.8; f.hunger = 60;
    const motion = new TankMotion(), renderer = new AsciiTank(fakeCanvas(1100, 495));
    renderer.resize(); motion.setGrid(renderer.cols, renderer.rows); motion.sync(s);
    grazeNaturally(s, f, meal => motion.noteMeal(meal));
    const p = motion.fish.get(f.id), target = motion.forageTarget(s, p);
    p.x = target.x; p.y = target.y;
    const sediment = () => {
      renderer.draw(s, motion, null, false, now);
      return renderer.cells.reduce((sum, cell) => sum + (["#d39a68","#a47652"].includes(cell?.color) ? 1 : 0), 0);
    };
    const before = sediment(), pool = s.ecology.detritus;
    motion.step(s, 0.05, now);
    assert.ok(motion.isGrazed("detritus", target.x));
    const after = sediment();
    assert.ok(after < before && after > before * 0.8, "only a small local patch disappears");
    assert.equal(s.ecology.detritus, pool, "local visual clearing does not change the actual pool again");
  } finally { delete globalThis.window; }
});
