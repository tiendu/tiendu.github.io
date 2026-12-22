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
    createTextNode: text => ({ textContent: text }), listeners:{}, addEventListener(name,handler){(this.listeners[name]??=[]).push(handler);}, emit(name){for(const fn of this.listeners[name]??[])fn();} };
  const now = Date.now();
  const legacy = createAquarium(now, 7);
  legacy.version = 1;
  delete legacy.ecology;
  delete legacy.stats.sprouted;
  for (const fish of legacy.fish) delete fish.genes;
  for (const plant of legacy.plants) delete plant.lastSpreadAt;
  legacy.fish[0].name = "Legacy";
  const values = new Map([[LEGACY_STORAGE_KEY, JSON.stringify(legacy)]]);
  let frame, interval, scheduled=0,canceled=0;
  globalThis.window = { localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    devicePixelRatio: 1, matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: handler => { frame = handler; return ++scheduled; },
    cancelAnimationFrame: () => {frame=null;canceled++;},
    setInterval(handler) { interval=handler; }, addEventListener() {}, confirm: () => true };
  globalThis.document = doc;
  return { root, field, click, panel, values, doc, frame: now => frame(now), pending:()=>Boolean(frame), scheduled:()=>scheduled, canceled:()=>canceled, tick:()=>interval() };
}

test("controller migrates a saved tank, shows genes & ecosystem metrics, toggles ambient and saves care actions", () => {
  const mock = mockController();
  try {
    const { root, field, click, panel, values, doc, frame } = mock;
    mountAquarium(root);
    assert.equal(field("residents").textContent, "9 creatures · 8 plants");
    assert.match(field("algae").textContent, /^\d+%$/);
    assert.match(field("tank-time").textContent, /\d\d:\d\d/);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).version, 5);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish[0].name, "Legacy");
    assert.equal(JSON.parse(values.get(LEGACY_STORAGE_KEY)).version, 1);
    assert.ok(field("inspect-traits").textContent);
    assert.ok(field("inspect-behavior").textContent);
    assert.equal(field("fish-list").children.length, 9);
    assert.equal(root.querySelectorAll('[data-action="add-fish"]').length, 0);
    assert.equal(root.querySelectorAll('[data-action="add-plant"]').length, 0);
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
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish.length, 9);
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
    click("feed");
    click("clean");
    assert.deepEqual(cues.map(([kind]) => kind), ["aquariumFeed", "aquariumClean"]);
    assert.ok(cues[0][1] > 0 && cues[0][1] <= 1);
    assert.equal(JSON.parse(values.get(STORAGE_KEY)).fish.length, 9);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});

test("native fullscreen entry and browser exit synchronize ambient, with no extra care controls",async()=>{
  const originalWindow=globalThis.window,originalDocument=globalThis.document;
  try{
    const {root,field,click,doc,frame}=mockController();
    let requested=0,exited=0;
    root.requestFullscreen=()=>{requested++;doc.fullscreenElement=root;doc.emit("fullscreenchange");return Promise.resolve();};
    doc.exitFullscreen=()=>{exited++;doc.fullscreenElement=null;doc.emit("fullscreenchange");return Promise.resolve();};
    mountAquarium(root);
    assert.ok(field("naturalist-summary").textContent.includes("17"));
    assert.ok(field("discoveries").children.length>=5);
    assert.ok(field("biofilm").textContent.endsWith("%"));
    click("ambient");await Promise.resolve();
    assert.equal(requested,1);assert.equal(doc.fullscreenElement,root);
    frame(performance.now()+5000);assert.ok(root.classList.contains("aquarium-controls-idle"));
    root.emit("pointermove");assert.ok(!root.classList.contains("aquarium-controls-idle"));
    doc.fullscreenElement=null;doc.emit("fullscreenchange");
    assert.ok(!root.classList.contains("aquarium-is-ambient"));
    click("ambient");await Promise.resolve();click("exit-ambient");
    assert.equal(exited,1);
  }finally{globalThis.window=originalWindow;globalThis.document=originalDocument;}
});

test("view control cycles and persists a presentation preference without modifying the tank save",()=>{
  const originalWindow=globalThis.window,originalDocument=globalThis.document;
  try{
    const {root,field,click,values,frame}=mockController();
    values.set("aquarium-view","wide");
    mountAquarium(root);
    assert.match(field("view-label").textContent,/WIDE/);
    frame(performance.now());
    const saved=values.get(STORAGE_KEY);
    click("view");
    assert.match(field("view-label").textContent,/CLOSE/);
    assert.equal(values.get("aquarium-view"),"close");
    click("view");
    assert.match(field("view-label").textContent,/NORMAL/);
    click("view");
    assert.match(field("view-label").textContent,/WIDE/);
    assert.equal(values.get(STORAGE_KEY),saved);
  }finally{globalThis.window=originalWindow;globalThis.document=originalDocument;}
});


test("visibility changes stop animation scheduling and resume exactly once without catch-up painting",()=>{
  const mock=mockController();
  try{
    mountAquarium(mock.root);
    assert.ok(mock.pending());
    mock.frame(100);const scheduled=mock.scheduled();
    mock.doc.hidden=true;mock.doc.emit("visibilitychange");
    assert.equal(mock.pending(),false);assert.equal(mock.canceled(),1);
    mock.doc.hidden=false;mock.doc.emit("visibilitychange");
    assert.equal(mock.scheduled(),scheduled+1);assert.ok(mock.pending());
    mock.doc.emit("visibilitychange");
    assert.equal(mock.scheduled(),scheduled+1);
    mock.frame(100000);assert.ok(mock.pending());
    assert.equal(JSON.parse(mock.values.get(STORAGE_KEY)).version,5);
  }finally{delete globalThis.window;delete globalThis.document;}
});

test("Feed unlocks after four seconds; repeated portions persist in localStorage",()=>{
  const originalNow=Date.now;
  let now=1760000000000;Date.now=()=>now;
  try{
    const {root,click,tick,values}=mockController();
    mountAquarium(root);
    const button=root.querySelector('[data-action="feed"]');
    click("feed");
    const first=JSON.parse(values.get(STORAGE_KEY)).food.length;
    assert.ok(first>0);assert.equal(button.disabled,true);
    now+=3999;tick();assert.equal(button.disabled,true);
    now+=1;tick();assert.equal(button.disabled,false);
    click("feed");
    const saved=JSON.parse(values.get(STORAGE_KEY));
    assert.ok(saved.food.length>first);
    assert.ok(saved.food.every(p=>p.remaining===1));
    assert.equal(button.disabled,true);
  }finally{Date.now=originalNow;delete globalThis.window;delete globalThis.document;}
});
