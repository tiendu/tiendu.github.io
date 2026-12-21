import { DAY, HOUR, LIMITS, SPECIES, PLANTS, DECOR, STAGE_LABELS, stageOf, TEMPERAMENTS, personalityOf, isFry } from "../species.mjs";
import {
  addFish, addPlant, addDecor, advance, clean, createAquarium, dayNumber, feed, moveObject,
  pendingCount, quality, releaseFish, removeObject, renameFish, restoreAquarium, trimPlant,
} from "../model.mjs";
import { loadAquarium, saveAquarium, latestAquarium, STORAGE_KEY } from "../storage.mjs";
import { TankMotion } from "./motion.mjs";
import { aquariumLight } from "../daylight.mjs";
import { TRAITS, normalizeGenes } from "../genetics.mjs";
import { AsciiTank } from "./renderer.mjs";

const AGE = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const DESCRIPTIONS = {
  guppy: "Playful midwater swimmer. Mature pairs can produce colorful offspring.",
  neon: "Fast shoaling fish. Keep a few together to watch them school.",
  betta: "Slow swimmer with flowing fins. Stays near the upper water.",
  angelfish: "Tall fins and graceful midwater movement. Mature pairs can breed.",
  cory: "Searches the lower water for food. Often stays near the substrate.",
  shrimp: "Small scavenger that helps remove waste. Can produce offspring.",
  snail: "Slow crawler that helps keep the tank clean.",
  kuhli: "Sinuous bottom-dweller that seeks sheltered spots.",
  oto: "Small algae grazer that forages near plants and hardscape.",
  endler: "Colorful schooling livebearer.",
  gourami: "Round-bodied surface swimmer with trailing feelers.",
  amano: "Active scavenger and algae grazer.",
  clam: "Stationary filter feeder; stays on the substrate.",
};
const PLANT_INFO = {
  grass: "A low, grassy carpet. Grows outward along the substrate.",
  vallisneria: "Long ribbon leaves that sway gently in the current.",
  anubias: "Broad, slow-growing leaves and a compact shape.",
  moss: "A dense patch of irregular green growth.",
  frogbit: "Floating leaves with long dangling roots.",
  duckweed: "Tiny floating leaves that spread quickly.",
  lily: "Floating pads on long stems, with occasional flowers at maturity.",
  ludwigia: "Red-leaved stems, adding warm contrast.",
  rotala: "Tall, fine-leaved stems that sway in the flow.",
  fern: "Branching fronds and shelter for small creatures.",
};

function setOptions(select, choices, preferred) {
  const signature = JSON.stringify(choices);
  if (select.dataset.signature !== signature) {
    select.replaceChildren(...choices.map(([value, label]) => {
      const option = document.createElement("option");
      option.value = String(value);
      option.textContent = label;
      return option;
    }));
    select.dataset.signature = signature;
  }
  const value = String(preferred ?? "");
  if (choices.some(([v]) => String(v) === value)) select.value = value;
  else if (choices.length) select.selectedIndex = 0;
  select.disabled = !choices.length;
}

export function mountAquarium(root, audio = null) {
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = "true";
  const sound = (kind, intensity = 0) => {
    try { audio?.play(kind, intensity); } catch { /* Sound must not block the tank. */ }
  };
  const q = name => root.querySelector("[data-" + name + "]");
  const actions = name => root.querySelectorAll('[data-action="' + name + '"]');
  const setText = (name, value) => { const node = q(name); if (node.textContent !== String(value)) node.textContent = String(value); };
  const disable = (name, value) => actions(name).forEach(node => { node.disabled = Boolean(value); });
  let storage;
  try { storage = window.localStorage; } catch { /* private or blocked storage */ }
  const saved = loadAquarium(storage);
  let state = saved.state;
  let protectedSave = Boolean(saved.protectedSave);
  let warning = saved.warning;
  let dirty = true;
  let redraw = true;
  let panel = "";
  let placement = null;
  let selectedFish = state.fish[0]?.id ?? null;
  let selectedPlant = state.plants[0]?.id ?? null;
  let selectedDecor = state.decor[0]?.id ?? null;
  let lastSaveAt = 0;
  let lastJournal = "";
  let motion = new TankMotion();
  const canvas = q("tank");
  const renderer = new AsciiTank(canvas);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let paused = reduced.matches;
  let frameTime = 0;
  let renderedAt = 0;
  let stopped = false;
  let ambient = false;
  let lastClock = "";

  if (!renderer.ctx) {
    canvas.hidden = true;
    q("no-canvas").hidden = false;
    paused = true;
  }

  function showWarning(message) {
    warning = message;
    q("warning").hidden = !message;
    setText("warning", message);
    setText("save-state", message ? "SESSION ONLY" : "LOCAL SAVE");
  }

  function commit(replace = false) {
    if (!dirty || protectedSave) return;
    lastSaveAt = Date.now();
    if (!saveAquarium(storage, state, { replace })) {
      const latest = latestAquarium(storage);
      if (!replace && latest && latest.revision > state.revision) {
        adoptExternal(latest);
        notify("Another tab saved first. Its latest tank was loaded; repeat your action if needed.");
      } else showWarning("Unable to save to this browser. Export a backup to keep this tank.");
    } else {
      dirty = false;
      showWarning("");
    }
  }

  function notify(message) {
    setText("status", message);
  }

  function changed(message, persist = true) {
    dirty = true;
    redraw = true;
    motion.sync(state);
    renderControls();
    if (message) notify(message);
    if (persist) commit();
  }

  function selected() {
    if (!state.fish.some(f => f.id === selectedFish)) selectedFish = state.fish[0]?.id ?? null;
    if (!state.plants.some(p => p.id === selectedPlant)) selectedPlant = state.plants[0]?.id ?? null;
    if (!state.decor.some(d => d.id === selectedDecor)) selectedDecor = state.decor[0]?.id ?? null;
    return {
      fish: state.fish.find(f => f.id === selectedFish),
      plant: state.plants.find(p => p.id === selectedPlant),
      decor: state.decor.find(d => d.id === selectedDecor),
    };
  }

  function renderClock(now = Date.now()) {
    const light = aquariumLight(state, now);
    const clock = light.clock + " · " + light.phase;
    if (lastClock !== clock) {
      lastClock = clock;
      setText("tank-time", clock);
      redraw = true;
    }
    setText("day", "DAY " + String(dayNumber(state, now)).padStart(2, "0"));
  }

  function renderControls() {
    const { fish, plant, decor } = selected();
    const now = Date.now();
    const water = quality(state);
    renderClock(now);
    setText("count", state.fish.length + " / " + LIMITS.fish);
    setText("life-count", pendingCount(state) + " expected · " + state.fish.filter(f => isFry(f, now)).length + " newborn · " + state.carcasses.length + " remains");
    actions("mono")[0].setAttribute("aria-pressed", String(state.monochrome));
    actions("mono")[0].textContent = state.monochrome ? "COLOR" : "MONO";
    setText("plant-count", state.plants.length + " / " + LIMITS.plants);
    setText("quality", water + "%");
    for (const pool of ["algae", "nutrients", "detritus"]) setText(pool, Math.round(state.ecology[pool]) + "%");
    q("water-meter").value = water;
    q("water-meter").setAttribute("aria-label", "Water quality " + water + " percent");
    disable("feed", !state.fish.length || state.food.length >= LIMITS.food);
    disable("add-fish", state.fish.length + pendingCount(state) >= LIMITS.fish);
    disable("add-plant", state.plants.length >= LIMITS.plants);
    disable("place-plant", state.plants.length >= LIMITS.plants || !renderer.ctx);
    disable("add-decor", state.decor.length >= LIMITS.decor);
    disable("place-decor", state.decor.length >= LIMITS.decor || !renderer.ctx);
    disable("move-plant", !renderer.ctx);
    disable("move-decor", !renderer.ctx);
    disable("motion", !renderer.ctx);
    disable("ambient", !renderer.ctx);

    setOptions(q("fish-list"), state.fish.map(f => [f.id, f.name + " (" + SPECIES[f.species].label + ")"]), selectedFish);
    q("no-fish").hidden = Boolean(fish);
    q("inspector").hidden = !fish;
    if (fish) {
      const health = Math.round(fish.health);
      const hunger = Math.round(fish.hunger);
      setText("inspect-species", SPECIES[fish.species].label);
      const age = Math.max(0, now - fish.bornAt);
      setText("inspect-age", age < DAY ? AGE.format(age / HOUR) + " h" : AGE.format(age / DAY) + " d");
      setText("inspect-stage", (isFry(fish, now) ? "Newborn" : STAGE_LABELS[stageOf(fish)]) + " · " + Math.round(fish.growthHours / (SPECIES[fish.species].matureDays * 24) * 100) + "%");
      setText("inspect-family", (fish.sex === "F" ? "F" : "M") + " / " + fish.generation);
      setText("inspect-personality", TEMPERAMENTS[personalityOf(fish)]);
      setText("inspect-behavior", paused ? "Motion paused" : motion.fish.get(fish.id)?.behavior ?? "Settling");
      const brood = state.broods.find(b => b.motherId === fish.id);
      setText("inspect-brood", brood ? (brood.kind === "live" ? "Expecting" : "Eggs") + " · " + Math.max(0, Math.ceil((brood.hatchAt - now) / HOUR)) + " h remaining" : "—");
      const genes = normalizeGenes(fish.genes, fish.id);
      setText("inspect-pattern", TRAITS.pattern[genes.pattern]);
      setText("inspect-fins-label", fish.species === "snail" ? "Antennae" : fish.species === "shrimp" ? "Appendages" : "Fin shape");
      setText("inspect-fins", TRAITS.fins[genes.fins]);
      setText("inspect-size", TRAITS.size[genes.size]);
      q("health").value = health;
      q("hunger").value = hunger;
      q("health").setAttribute("aria-label", "Health " + health + " percent");
      q("hunger").setAttribute("aria-label", "Hunger " + hunger + " percent");
      setText("health-text", health + "%");
      setText("hunger-text", hunger + "%");
      const input = q("name");
      if (input.dataset.fish !== String(fish.id) || document.activeElement !== input) {
        input.value = fish.name;
        input.dataset.fish = String(fish.id);
      }
    }

    setOptions(q("plant-list"), state.plants.map(p => [p.id, PLANTS[p.species].label + " #" + p.id]), selectedPlant);
    q("no-plants").hidden = Boolean(plant);
    q("plant-inspector").hidden = !plant;
    if (plant) {
      setText("plant-growth", "Growth: " + Math.round(plant.growth * 100) + "%");
      if (document.activeElement !== q("plant-x")) q("plant-x").value = String(Math.round(plant.x * 100));
    }
    setOptions(q("decor-list"), state.decor.map(d => [d.id, DECOR[d.species].label + " #" + d.id]), selectedDecor);
    q("no-decor").hidden = Boolean(decor);
    q("decor-inspector").hidden = !decor;
    if (decor && document.activeElement !== q("decor-x")) q("decor-x").value = String(Math.round(decor.x * 100));

    const journalSignature = JSON.stringify(state.events);
    if (lastJournal !== journalSignature) {
      lastJournal = journalSignature;
      q("journal").replaceChildren(...state.events.map(event => {
        const li = document.createElement("li");
        const time = document.createElement("time");
        time.dateTime = new Date(event.time).toISOString();
        time.textContent = new Date(event.time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        li.append(time, document.createTextNode(event.message));
        return li;
      }));
      setText("journal-count", "(" + state.events.length + ")");
    }
    setText("totals", "Added " + state.stats.added + " · Born " + state.stats.born + " · Lost " + state.stats.lost + " · Rehomed " + state.stats.released + " · Sprouted " + state.stats.sprouted);
  }

  function updateSpeciesPreview() {
    const species = q("species").value;
    setText("species-sprite", SPECIES[species].sprites[2].join("\n"));
    setText("species-description", DESCRIPTIONS[species]);
    setText("plant-description", PLANT_INFO[q("plant-species").value]);
  }

  function setPanel(name) {
    if (placement) cancelPlacement();
    panel = panel === name ? "" : name;
    for (const button of root.querySelectorAll("[data-panel]")) button.setAttribute("aria-expanded", String(button.dataset.panel === panel));
    for (const section of root.querySelectorAll("[data-section]")) section.hidden = section.dataset.section !== panel;
    renderControls();
    redraw = true;
  }

  function inspect(id) {
    if (!state.fish.some(f => f.id === id)) return;
    selectedFish = id;
    if (panel !== "fish") setPanel("fish");
    else renderControls();
    redraw = true;
    notify("Inspecting " + state.fish.find(f => f.id === id).name + ".");
  }

  function cancelPlacement() {
    placement = null;
    q("placement").hidden = true;
    redraw = true;
  }

  function startPlacement(kind, move = false) {
    if (!renderer.ctx) return;
    const item = selected()[kind];
    if (move && !item) return;
    const species = move ? item.species : q(kind === "plant" ? "plant-species" : "decor-species").value;
    placement = { kind, species, id: move ? item.id : null, surface: kind === "plant" && PLANTS[species].layer === "surface" };
    q("placement").hidden = false;
    setText("placement-label", "Tap the tank to " + (move ? "move" : "place") + " " + (kind === "plant" ? PLANTS : DECOR)[species].label.toLowerCase() + ".");
    redraw = true;
    canvas.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  function addObject(kind, x, species) {
    const item = kind === "plant" ? addPlant(state, species, x) : addDecor(state, species, x);
    if (!item) { notify("This tank has reached its " + (kind === "plant" ? "plant" : "hardscape") + " limit."); return; }
    if (kind === "plant") selectedPlant = item.id;
    else selectedDecor = item.id;
    changed("Added " + (kind === "plant" ? PLANTS : DECOR)[species].label.toLowerCase() + ".");
    sound("aquariumPlant");
  }

  function setPaused(next) {
    paused = next;
    const button = actions("motion")[0];
    button.textContent = paused ? "RESUME MOTION" : "PAUSE MOTION";
    button.setAttribute("aria-pressed", String(paused));
    frameTime = 0;
    redraw = true;
  }

  function setAmbient(next) {
    if (!renderer.ctx || ambient === next) return;
    cancelPlacement();
    ambient = next;
    root.classList.toggle("aquarium-is-ambient", ambient);
    document.body.classList.toggle("aquarium-ambient-active", ambient);
    const enter = actions("ambient")[0];
    const exit = actions("exit-ambient")[0];
    enter.setAttribute("aria-pressed", String(ambient));
    exit.hidden = !ambient;
    redraw = true;
    if (ambient) exit.focus();
    else enter.focus();
  }

  function replaceTank(next) {
    state = next;
    protectedSave = false;
    selectedFish = next.fish[0]?.id ?? null;
    selectedPlant = next.plants[0]?.id ?? null;
    selectedDecor = next.decor[0]?.id ?? null;
    q("name").dataset.fish = "";
    motion = new TankMotion();
    cancelPlacement();
    changed("Tank loaded.", false);
    commit(true);
  }

  function exportSave() {
    advance(state);
    const file = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = "aquarium-save.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Tank backup exported.");
  }

  async function importSave(file) {
    if (!file) return;
    try {
      if (file.size > 250_000) throw new Error("too large");
      const next = restoreAquarium(JSON.parse(await file.text()));
      if (!next) throw new Error("invalid save");
      if (!window.confirm("Replace your current aquarium with this saved tank?")) return;
      advance(next);
      replaceTank(next);
    } catch {
      notify("Could not import that file. Choose a valid Aquarium JSON backup.");
    }
  }

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    if (button.dataset.panel) { setPanel(button.dataset.panel); return; }
    const action = button.dataset.action;
    switch (action) {
      case "feed": {
        const count = feed(state);
        if (count) { changed("Food dropped. Hungry fish will swim toward it."); sound("aquariumFeed", Math.min(1, count / 16)); }
        else changed("No more food can be added right now.");
        break;
      }
      case "clean": {
        const improvement = clean(state);
        changed(improvement ? "Water changed. Quality is now " + quality(state) + "%." : "Substrate cleaned. Some algae and nutrients remain.");
        sound("aquariumClean");
        break;
      }
      case "ambient": setAmbient(true); break;
      case "exit-ambient": setAmbient(false); break;
      case "mono":
        state.monochrome = !state.monochrome;
        changed(state.monochrome ? "Monochrome display enabled." : "Color display enabled.");
        break;
      case "motion":
        setPaused(!paused);
        renderControls();
        notify(paused ? "Motion paused. Aquarium life still progresses." : "Motion resumed.");
        break;
      case "add-fish": {
        const fish = addFish(state, q("species").value);
        if (!fish) { notify("The tank is full."); break; }
        selectedFish = fish.id;
        changed("Welcomed " + SPECIES[fish.species].label.toLowerCase() + " #" + fish.id + ".");
        sound("aquariumAdd");
        break;
      }
      case "release": {
        const fish = selected().fish;
        if (fish && window.confirm("Rehome " + fish.name + "?")) {
          if (releaseFish(state, fish.id)) { changed(fish.name + " was rehomed."); sound("aquariumTap"); }
          else changed("That creature is no longer in the tank.");
        }
        break;
      }
      case "add-plant": addObject("plant", Number(q("plant-new-x").value) / 100, q("plant-species").value); break;
      case "add-decor": addObject("decor", Number(q("decor-new-x").value) / 100, q("decor-species").value); break;
      case "place-plant": startPlacement("plant"); break;
      case "place-decor": startPlacement("decor"); break;
      case "move-plant": startPlacement("plant", true); break;
      case "move-decor": startPlacement("decor", true); break;
      case "cancel-place": cancelPlacement(); notify("Placement cancelled."); break;
      case "remove-plant":
      case "remove-decor": {
        const kind = action === "remove-plant" ? "plant" : "decor";
        const item = selected()[kind];
        if (item && removeObject(state, kind, item.id)) { changed("Removed " + (kind === "plant" ? PLANTS : DECOR)[item.species].label.toLowerCase() + "."); sound("aquariumTap"); }
        break;
      }
      case "trim": {
        const plant = selected().plant;
        if (plant && trimPlant(state, plant.id)) { changed("Trimmed " + PLANTS[plant.species].label.toLowerCase() + "."); sound("aquariumPlant"); }
        break;
      }
      case "export": exportSave(); break;
      case "import": q("import-file").click(); break;
      case "reset":
        if (window.confirm("Reset your aquarium? All current creatures and plants will be replaced.")) replaceTank(createAquarium());
        break;
      default: break;
    }
  });

  canvas.addEventListener("click", event => {
    if (ambient) return;
    if (placement) {
      const { x } = renderer.coordinates(event);
      const current = placement;
      cancelPlacement();
      if (current.id !== null) {
        if (moveObject(state, current.kind, current.id, x)) changed("Position updated.");
      } else addObject(current.kind, x, current.species);
      return;
    }
    const id = renderer.hit(event);
    if (id !== null) { inspect(id); sound("aquariumTap"); }
  });
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && ambient) { setAmbient(false); return; }
    if (event.key === "Escape" && placement) { cancelPlacement(); notify("Placement cancelled."); }
  });

  setOptions(q("species"), Object.entries(SPECIES).map(([k, v]) => [k, v.label]), "guppy");
  setOptions(q("plant-species"), Object.entries(PLANTS).map(([k, v]) => [k, v.label]), "grass");
  setOptions(q("decor-species"), Object.entries(DECOR).map(([k, v]) => [k, v.label]), "rock");
  q("species").addEventListener("change", updateSpeciesPreview);
  q("plant-species").addEventListener("change", updateSpeciesPreview);
  q("fish-list").addEventListener("change", () => { selectedFish = Number(q("fish-list").value); renderControls(); redraw = true; });
  q("plant-list").addEventListener("change", () => { selectedPlant = Number(q("plant-list").value); renderControls(); redraw = true; });
  q("decor-list").addEventListener("change", () => { selectedDecor = Number(q("decor-list").value); renderControls(); redraw = true; });
  for (const kind of ["plant", "decor"]) {
    const control = q(kind + "-x");
    control.addEventListener("input", () => {
      const item = selected()[kind];
      if (item && moveObject(state, kind, item.id, Number(control.value) / 100)) {
        dirty = true; redraw = true;
      }
    });
    control.addEventListener("change", () => { commit(); notify("Position updated."); });
  }
  q("rename-form").addEventListener("submit", event => {
    event.preventDefault();
    if (renameFish(state, selectedFish, q("name").value)) changed("Creature renamed.");
  });
  q("import-file").addEventListener("change", () => {
    const file = q("import-file").files?.[0];
    q("import-file").value = "";
    void importSave(file);
  });

  function tick(silent = false) {
    renderClock();
    const fish = selected().fish;
    if (fish && panel === "fish") {
      setText("inspect-behavior", paused ? "Motion paused" : motion.fish.get(fish.id)?.behavior ?? "Settling");
      const brood = state.broods.find(b => b.motherId === fish.id);
      setText("inspect-brood", brood ? (brood.kind === "live" ? "Expecting" : "Eggs") + " · " + Math.max(0, Math.ceil((brood.hatchAt - Date.now()) / HOUR)) + " h remaining" : "—");
    }
    const oldFood = state.food.length;
    const oldJournal = state.events[0];
    const previousBirths = state.stats.born;
    const hours = advance(state);
    if (!silent && hours === 1 && !document.hidden && state.stats.born > previousBirths) sound("aquariumHatch");
    if (hours || oldFood !== state.food.length) {
      changed(null, false);
      if (state.events[0] !== oldJournal && state.events[0]) notify(state.events[0].message);
    }
    if (dirty && Date.now() - lastSaveAt >= 5000) commit();
  }

  function frame(now) {
    if (stopped) return;
    if (!document.hidden) {
      if (renderer.resize()) redraw = true;
      const interval = renderer.width < 600 ? 50 : 33;
      if (redraw || (!paused && now - renderedAt >= interval)) {
        const dt = frameTime ? Math.min(0.1, (now - frameTime) / 1000) : 0;
        motion.setGrid(renderer.cols, renderer.rows);
        if (!paused && renderer.ctx && motion.step(state, dt, Date.now())) { dirty = true; renderControls(); }
        motion.sync(state);
        renderer.draw(state, motion, !ambient && panel === "fish" ? selectedFish : null, placement, Date.now());
        renderedAt = now;
        frameTime = now;
        redraw = false;
      }
    }
    window.requestAnimationFrame(frame);
  }

  function adoptExternal(next) {
    advance(next);
    state = next;
    dirty = false;
    motion = new TankMotion();
    cancelPlacement();
    renderControls();
    showWarning("");
  }

  function externalSave(event) {
    if (event.key !== STORAGE_KEY || !event.newValue || protectedSave) return;
    try {
      const next = restoreAquarium(JSON.parse(event.newValue));
      if (!next || next.revision <= state.revision) return;
      adoptExternal(next);
      notify("Tank updated from another tab.");
    } catch { /* another tab wrote an invalid save; retain this session */ }
  }

  window.addEventListener("storage", externalSave);
  window.addEventListener("pagehide", () => { commit(); stopped = true; });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    stopped = false;
    frameTime = 0;
    tick(true);
    window.requestAnimationFrame(frame);
  });
  document.addEventListener("visibilitychange", () => {
    frameTime = 0;
    if (document.hidden) commit();
    else tick(true);
  });
  // ResizeObserver is optional; the frame loop also watches canvas dimensions.
  if (typeof ResizeObserver === "function") new ResizeObserver(() => { redraw = true; }).observe(canvas);
  if (typeof reduced.addEventListener === "function") reduced.addEventListener("change", event => { if (event.matches) setPaused(true); });

  updateSpeciesPreview();
  showWarning(warning);
  setPaused(paused);
  changed(saved.warning || state.events[0]?.message || "Your aquarium is ready.");
  window.setInterval(tick, 1000);
  window.requestAnimationFrame(frame);
}
