// Dependency-free DOM double for controller wiring. This is not a browser or
// a layout test; the separate renderer tests exercise Canvas geometry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAquarium } from "../model.mjs";
import { LEGACY_STORAGE_KEY, STORAGE_KEY } from "../storage.mjs";
import { mountAquarium } from "../client/app.mjs";

const markup = readFileSync(new URL("../Game.astro", import.meta.url), "utf8").split("---")[2];

function mockController() {
  let doc;
  class MockNode {
    constructor(tag = "", attrs = {}) {
      this.tag = tag;
      this.attrs = { ...attrs };
      this.dataset = Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith("data-")).map(([key, value]) => [key.slice(5), value]));
      this.listeners = {};
      this.children = [];
      this.textContent = "";
      this.value = attrs.value || "";
      this.hidden = Object.hasOwn(attrs, "hidden");
      this.disabled = false;
      const classes = new Set((attrs.class || "").split(/\s+/));
      this.classList = {
        toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
        contains: name => classes.has(name),
      };
    }
    setAttribute(key, value) { this.attrs[key] = value; }
    replaceChildren(...children) { this.children = children; if (this.tag === "select") this.value = children[0]?.value || ""; }
    append(...children) { this.children.push(...children); }
    set selectedIndex(i) { this.value = this.children[i]?.value || ""; }
    addEventListener(name, handler) { (this.listeners[name] ||= []).push(handler); }
    emit(name, event = {}) { for (const fn of this.listeners[name] || []) fn({ target: this, preventDefault() {}, ...event }); }
    closest(tag) { return this.tag === tag ? this : null; }
    focus() { doc.activeElement = this; }
    scrollIntoView() {}
    click() { this.emit("click"); }
  }

  const nodes = [];
  for (const [, tag, raw] of markup.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/g)) {
    const attrs = {};
    for (const [, key, quoted] of raw.matchAll(/([a-zA-Z][\w-]*)(?:="([^"]*)")?/g)) attrs[key] = quoted ?? "";
    nodes.push(new MockNode(tag, attrs));
  }
  const root = nodes.find(node => Object.hasOwn(node.attrs, "data-aquarium"));
  const matches = (node, selector) => {
    const [, field, value] = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return Object.hasOwn(node.attrs, field) && (value === undefined || node.attrs[field] === value);
  };
  root.querySelectorAll = selector => nodes.filter(node => matches(node, selector));
  root.querySelector = selector => root.querySelectorAll(selector)[0];
  root.contains = node => nodes.includes(node);
  const field = name => root.querySelector("[data-" + name + "]");
  const click = action => root.emit("click", { target: root.querySelector('[data-action="' + action + '"]') });
  const panel = name => root.emit("click", { target: root.querySelector('[data-panel="' + name + '"]') });
  const ctx = {
    setTransform() {}, measureText() { return { width: 7 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    fillRect() {}, fillText() {},
  };
  const canvas = field("tank");
  Object.assign(canvas, { clientWidth: 374, clientHeight: 388, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 374, height: 388 }) });
  doc = { activeElement: null, body: new MockNode("body"), createElement: tag => new MockNode(tag),
    createTextNode: text => ({ textContent: text }), addEventListener() {} };
  const now = Date.now();
  const legacy = createAquarium(now, 7);
  legacy.version = 1;
  delete legacy.ecology;
  delete legacy.stats.sprouted;
  for (const fish of legacy.fish) delete fish.genes;
  for (const plant of legacy.plants) delete plant.lastSpreadAt;
  legacy.fish[0].name = "Legacy";
  const values = new Map([[LEGACY_STORAGE_KEY, JSON.stringify(legacy)]]);
  let frame;
  globalThis.window = { localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    devicePixelRatio: 1, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: handler => { frame = handler; },
    setInterval() {}, addEventListener() {}, confirm: () => true };
  globalThis.document = doc;
  return { root, field, click, panel, values, doc, frame: now => frame(now) };
}

test("controller migrates a saved tank, shows genes & ecosystem metrics, toggles ambient and saves care actions", () => {
  const mock = mockController();
  try {
    const { root, field, click, panel, values, doc, frame } = mock;
    mountAquarium(root);
    assert.equal(field("count").textContent, "9 / 30");
    assert.match(field("algae").textContent, /^\d+%$/);
    assert.match(field("tank-time").textContent, /\d\d:\d\d/);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).version, 3);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish[0].name, "Legacy");
    assert.equal(JSON.parse(values.get(LEGACY_STORAGE_KEY)).version, 1);
    panel("fish");
    assert.equal(root.querySelector('[data-section="fish"]').hidden, false);
    assert.ok(field("inspect-pattern").textContent);
    assert.ok(field("inspect-personality").textContent);
    assert.ok(field("inspect-behavior").textContent);
    assert.equal(field("species").children.length, 13);
    assert.equal(field("plant-species").children.length, 10);
    click("mono");
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).monochrome, true);
    click("mono");
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).monochrome, false);
    click("ambient");
    assert.equal(root.classList.contains("aquarium-is-ambient"), true);
    assert.equal(doc.body.classList.contains("aquarium-ambient-active"), true);
    assert.equal(doc.activeElement.attrs["data-action"], "exit-ambient");
    assert.equal(root.querySelector('[data-action="exit-ambient"]').hidden, false);
    frame(100);
    frame(150);
    root.emit("keydown", { key: "Escape" });
    assert.equal(root.classList.contains("aquarium-is-ambient"), false);
    assert.equal(doc.activeElement.attrs["data-action"], "ambient");
    assert.equal(root.querySelector('[data-action="exit-ambient"]').hidden, true);
    click("feed");
    assert.ok(JSON.parse(values.get(STORAGE_KEY)).food.length > 0);
    click("clean");
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).food.length, 0);
    click("add-fish");
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish.length, 10);
    assert.equal(field("count").textContent, "10 / 30");
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("aquarium sound cues follow successful care actions without affecting saves", () => {
  const { root, field, click, values, panel } = mockController();
  const cues = [];
  try {
    mountAquarium(root, { play: (kind, intensity) => cues.push([kind, intensity]) });
    assert.equal(cues.length, 0, "loading an old tank is silent");
    assert.equal(root.querySelectorAll("[data-game-sound]").length, 2);
    click("feed");
    click("clean");
    panel("fish");
    click("add-fish");
    assert.equal(field("count").textContent, "10 / 30");
    panel("plants");
    click("add-plant");
    assert.deepEqual(cues.map(([kind]) => kind), ["aquariumFeed", "aquariumClean", "aquariumAdd", "aquariumPlant"]);
    assert.ok(cues[0][1] > 0 && cues[0][1] <= 1);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish.length, 10);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});
