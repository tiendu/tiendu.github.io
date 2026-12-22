import { DAY, HOUR, SPECIES, PLANTS, STAGE_LABELS, stageOf, TEMPERAMENTS, personalityOf, isFry } from "../species.mjs";
import { dayNumber, quality, renameFish } from "../model.mjs";
import { createHabitat, restoreHabitat, advanceClock, simTime, canClean, canFeed, feedHabitat, cleanHabitat } from "../habitat.mjs";
import { loadAquarium, saveAquarium, latestAquarium, STORAGE_KEY } from "../storage.mjs";
import { TankMotion } from "./motion.mjs";
import { aquariumLight } from "../daylight.mjs";
import { TRAITS, LIFESTYLE, normalizeGenes, normalizeLifestyle } from "../genetics.mjs";
import { seasonFor } from "../journal.mjs";
import { updateWaterAmbience } from "./water-ambience.mjs";
import { readView, writeView, nextView } from "./view.mjs";
import { AsciiTank } from "./renderer.mjs";

/** @param {Pick<ReturnType<typeof import("../../shared/game-audio").createGameAudio>, "play"> | null} [audio] */
export function mountAquarium(root, audio = null) {
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = "true";
  const q = name => root.querySelector("[data-" + name + "]");
  const actions = name => root.querySelectorAll('[data-action="' + name + '"]');
  const setText = (name, value) => { const node = q(name); if (node.textContent !== String(value)) node.textContent = String(value); };
  const disable = (name, value) => actions(name).forEach(node => { node.disabled = Boolean(value); });
  const sound = (kind, intensity = 0) => { try { audio?.play(kind, intensity); } catch { /* Optional. */ } };
  let storage;
  try { storage = window.localStorage; } catch { /* Unavailable. */ }
  const saved = loadAquarium(storage);
  let state = saved.state;
  let protectedSave = Boolean(saved.protectedSave), dirty = true, redraw = true;
  let selectedFish = state.fish[0]?.id ?? null, lastSaveAt = 0, lastJournal = "", lastNaturalist = "", lastClock = "", lastList = "";
  let motion = new TankMotion(), ambient = false, stopped = false, frameTime = 0, renderedAt = 0;
  let ambientInput=0, controlsIdle=false, fullscreenOwned=false, soundActivity=0, soundPan=0;
  let raf=null, lastGrid=null;
  const canvas = q("tank"), renderer = new AsciiTank(canvas);
  renderer.setViewMode(readView(storage));
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let paused = reduced.matches || !renderer.ctx;
  if (!renderer.ctx) { canvas.hidden = true; q("no-canvas").hidden = false; }

  function showWarning(message) {
    q("warning").hidden = !message;
    setText("warning", message);
    setText("save-state", message ? "SESSION ONLY" : "LOCAL SAVE");
  }
  function notify(message) { setText("status", message); }
  function commit(replace = false) {
    if (!dirty || protectedSave) return;
    lastSaveAt = Date.now();
    if (saveAquarium(storage, state, { replace })) { dirty = false; showWarning(""); return; }
    const latest = latestAquarium(storage);
    if (!replace && latest && latest.revision > state.revision) {
      adoptExternal(latest);
      notify("Your tank was updated in another tab.");
    } else showWarning("Unable to save. Export a backup in settings.");
  }

  function selected() {
    if (!state.fish.some(f => f.id === selectedFish)) selectedFish = state.fish[0]?.id ?? null;
    return state.fish.find(f => f.id === selectedFish);
  }

  function renderClock() {
    const now = simTime(state), light = aquariumLight(state, now);
    const label = "DAY " + String(dayNumber(state, now)).padStart(2, "0") + " · " + light.clock + " · " + light.phase;
    if (lastClock !== label) {
      lastClock = label;
      setText("day", "DAY " + String(dayNumber(state, now)).padStart(2, "0"));
      setText("tank-time", light.clock + " · " + light.phase);
      redraw = true;
    }
  }

  function renderControls() {
    const now = simTime(state), fish = selected(), water = quality(state), e = state.ecology;
    renderClock();
    const condition = Math.min(water, e.oxygen + 12, 100 - e.glass * 0.72);
    const waterState = condition >= 75 ? ["clear", "Clear water"] : condition >= 48 ? ["cloudy", "Cloudy water"] : ["polluted", "Polluted water"];
    q("water-state").dataset.condition = waterState[0];
    setText("water-state", waterState[1]);
    setText("residents", state.fish.length + (state.fish.length === 1 ? " creature" : " creatures") + " · " + state.plants.length + (state.plants.length === 1 ? " plant" : " plants"));
    const hungry = state.fish.filter(f => f.hunger >= 65).length;
    const peckish = state.fish.filter(f => f.hunger >= 35).length;
    setText("appetite", !state.fish.length ? "Waiting for life" : hungry ? hungry + " hungry" : peckish ? peckish + " peckish" : "Content");
    setText("quality", water + "%");
    for (const pool of ["oxygen", "glass", "algae", "nutrients", "detritus", "microbes", "biofilm"]) setText(pool, Math.round(e[pool]) + "%");
    setText("season", seasonFor(state,now));
    disable("feed", !canFeed(state));
    disable("clean", !canClean(state));
    disable("ambient", !renderer.ctx);
    disable("view", !renderer.ctx);
    setText("view-label","VIEW "+renderer.viewMode.toUpperCase()+" ↻");
    actions("view")[0].setAttribute("aria-label",q("residents").textContent+". View "+renderer.viewMode+". Change to "+nextView(renderer.viewMode)+" view.");
    disable("motion", !renderer.ctx);
    actions("mono")[0].setAttribute("aria-pressed", String(state.monochrome));
    actions("mono")[0].textContent = state.monochrome ? "COLOR" : "MONO";
    const select = q("fish-list");
    const list = state.fish.map(f => [f.id, f.name]);
    const signature = JSON.stringify(list);
    if (signature !== lastList) {
      lastList = signature;
      select.replaceChildren(...list.map(([id, name]) => {
        const option = document.createElement("option"); option.value = String(id); option.textContent = name; return option;
      }));
    }
    select.disabled = !fish;
    if (fish) select.value = String(fish.id);
    q("no-fish").hidden = Boolean(fish);
    q("inspector").hidden = !fish;
    if (fish) {
      const health = Math.round(fish.health), hunger = Math.round(fish.hunger);
      setText("inspect-species", SPECIES[fish.species].label + (fish.rare ? " · " + fish.rare : ""));
      const age = Math.max(0, now - fish.bornAt);
      setText("inspect-age", (age < DAY ? Math.floor(age / HOUR) + "h" : (age / DAY).toFixed(1) + "d") + " · Gen " + fish.generation);
      setText("inspect-stage", isFry(fish, now) ? "Newborn" : STAGE_LABELS[stageOf(fish)]);
      q("health").value = health; q("hunger").value = hunger;
      setText("health-text", health + "%"); setText("hunger-text", hunger + "%");
      q("health").setAttribute("aria-label", "Health " + health + "%");
      q("hunger").setAttribute("aria-label", "Hunger " + hunger + "%");
      setText("inspect-behavior", TEMPERAMENTS[personalityOf(fish)] + " · " + (paused ? "Paused" : motion.fish.get(fish.id)?.behavior ?? "Settling"));
      const brood = state.broods.find(b => b.motherId === fish.id);
      setText("inspect-brood", brood ? (brood.kind === "live" ? "Expecting" : "Eggs") + " · " + Math.max(0, Math.ceil((brood.hatchAt - now) / HOUR)) + "h" : "—");
      const genes = normalizeGenes(fish.genes, fish.id);
      const lifestyle=normalizeLifestyle(fish.lifestyle,fish.id);
      setText("inspect-traits", [TRAITS.pattern[genes.pattern], TRAITS.fins[genes.fins], TRAITS.size[genes.size],LIFESTYLE.pace[lifestyle.pace],LIFESTYLE.metabolism[lifestyle.metabolism]].join(" · "));
      setText("inspect-lineage",fish.lineage?.length?fish.lineage.map(id=>state.fish.find(f=>f.id===id)?.name??"#"+id).join(" + "):"Not recorded");
      const input = q("name");
      if (input.dataset.fish !== String(fish.id) || document.activeElement !== input) { input.value = fish.name; input.dataset.fish = String(fish.id); }
    }
    const journalSignature = JSON.stringify(state.events);
    if (journalSignature !== lastJournal) {
      lastJournal = journalSignature;
      q("journal").replaceChildren(...state.events.map(event => {
        const li = document.createElement("li"), time = document.createElement("time");
        time.textContent = "D" + dayNumber(state, event.time) + " " + aquariumLight(state, event.time).clock;
        li.append(time, document.createTextNode(event.message)); return li;
      }));
    }
    const naturalistSignature=JSON.stringify(state.journal);
    if(naturalistSignature!==lastNaturalist){
      lastNaturalist=naturalistSignature;
      const j=state.journal, species=Object.entries(j.species), plants=Object.entries(j.plants);
      const oldest=j.oldest?" · Oldest: "+j.oldest.name+" ("+(j.oldest.hours/24).toFixed(1)+"d)":"";
      setText("naturalist-summary",species.length+" / "+Object.keys(SPECIES).length+" creature species · "+plants.length+" / "+Object.keys(PLANTS).length+" plants"+oldest);
      q("discoveries").replaceChildren(...[
        ...species.map(([key,r])=>SPECIES[key].label+" · First D"+dayNumber(state,r.first)+" · Gen "+r.generation+" · "+r.born+" born · "+r.lost+" lost"+(r.variants.length?" · "+r.variants.join(", "):"")),
        ...plants.map(([key,r])=>PLANTS[key].label+" · First D"+dayNumber(state,r.first)+" · "+r.seen+" observed")
      ].map(label=>{const li=document.createElement("li");li.textContent=label;return li;}));
      q("observations").replaceChildren(...j.history.slice(0,12).map(event=>{
        const li=document.createElement("li"), time=document.createElement("time");
        time.textContent="D"+dayNumber(state,event.time)+" "+aquariumLight(state,event.time).clock;
        li.append(time,document.createTextNode(event.message));return li;
      }));
    }
    setText("totals", "Arrived " + state.stats.added + " · Born " + state.stats.born + " · Lost " + state.stats.lost + " · Sprouted " + state.stats.sprouted);
  }

  function changed(message, persist = true) {
    dirty = true; redraw = true; motion.sync(state); renderControls();
    if (message) notify(message);
    if (persist) commit();
  }

  function setPaused(next) {
    paused = next;
    const button = actions("motion")[0];
    button.textContent = paused ? "RESUME MOTION" : "PAUSE MOTION";
    button.setAttribute("aria-pressed", String(paused)); frameTime = 0; redraw = true;
  }

  function wakeAmbient(){
    ambientInput=performance.now();
    if(controlsIdle){controlsIdle=false;root.classList.toggle("aquarium-controls-idle",false);}
  }
  function setAmbient(next) {
    if (!renderer.ctx || ambient === next) return;
    ambient = next;wakeAmbient();
    if(ambient&&typeof root.requestFullscreen==="function"){
      try { Promise.resolve(root.requestFullscreen()).then(()=>{
        fullscreenOwned=document.fullscreenElement===root;
        if(fullscreenOwned&&!ambient){fullscreenOwned=false;void Promise.resolve(document.exitFullscreen?.()).catch(()=>{});}
      }).catch(()=>{}); } catch { /* CSS ambient mode is always available. */ }
    }else if(!ambient&&document.fullscreenElement===root){
      fullscreenOwned=false;try{void Promise.resolve(document.exitFullscreen?.()).catch(()=>{});}catch{}
    }
    root.classList.toggle("aquarium-is-ambient", ambient);
    document.body.classList.toggle("aquarium-ambient-active", ambient);
    const enter = actions("ambient")[0], exit = actions("exit-ambient")[0];
    enter.setAttribute("aria-pressed", String(ambient)); exit.hidden = !ambient;
    redraw = true; (ambient ? exit : enter).focus();
  }

  function replaceTank(next) {
    state = next; protectedSave = false; selectedFish = next.fish[0]?.id ?? null;
    q("name").dataset.fish = ""; motion = new TankMotion();lastGrid=null;
    changed("Tank loaded.", false); commit(true);
  }

  function tick(silent = false, active = !document.hidden) {
    const old = state.events[0], births = state.stats.born, arrivals = state.stats.added;
    const oldTime = simTime(state), hadParticles=Boolean(state.food.length||state.deposits.length);
    if (active) for (const fish of state.fish) {
      const pos = motion.fish.get(fish.id);
      if (pos) { fish.x = Math.max(0.06, Math.min(0.94, pos.x)); fish.y = pos.y; fish.dir = pos.dir; }
    }
    const hours = advanceClock(state, Date.now(), active,
      active && !paused && !document.hidden ? meal => motion.noteMeal(meal) : null, active && !paused && !document.hidden);
    if (simTime(state) !== oldTime) dirty = true;
    if (hours || (simTime(state)!==oldTime&&(hadParticles||state.food.length||state.deposits.length))) redraw = true;
    motion.sync(state); renderControls();
    soundActivity*=.72;soundPan*=.82;
    updateWaterAmbience({water:quality(state),oxygen:state.ecology.oxygen,light:aquariumLight(state,simTime(state)).level,
      activity:Math.min(1,state.food.length/35+soundActivity),pan:soundPan});
    if (state.events[0] !== old && state.events[0]) notify(state.events[0].message);
    if (!silent && active && hours === 1) {
      if (state.stats.born > births) sound("aquariumHatch");
      else if (state.stats.added > arrivals) sound("aquariumAdd");
    }
    if (dirty && Date.now() - lastSaveAt >= 8000) commit();
  }

  function dropFood(x) {
    tick();
    const count = feedHabitat(state, x);
    if (count) {
      soundActivity=.7;soundPan=(x-.5)*1.2;
      if(!paused)renderer.beginFeedRipple(x,motion.elapsed);
      changed(state.fish.some(f=>f.hunger>=35)?"Food is sinking. Leftovers stay on the bed.":"Food added. Content residents may leave leftovers.");
      sound("aquariumFeed", Math.min(1, count / 16));
    } else notify(state.fish.length ? "Let the food settle before feeding again." : "New life will arrive when the tank is healthy.");
  }

  function exportSave() {
    tick(true);
    const file = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file), link = document.createElement("a");
    link.href = url; link.download = "aquarium-save.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify("Tank backup exported.");
  }

  async function importSave(file) {
    if (!file) return;
    try {
      if (file.size > 250_000) throw new Error("too large");
      const next = restoreHabitat(JSON.parse(await file.text()));
      if (!next) throw new Error("invalid save");
      if (!window.confirm("Replace your current aquarium with this saved tank?")) return;
      advanceClock(next, Date.now(), false); replaceTank(next);
    } catch { notify("Could not import that file. Choose a valid Aquarium JSON backup."); }
  }

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    switch (button.dataset.action) {
      case "feed": dropFood(0.5); break;
      case "clean":
        tick();
        if (cleanHabitat(state)) {
          soundActivity=.95;
          if (!paused) renderer.beginCleanWave(motion.elapsed);
          changed("Debris removed. The water is gradually clearing.");
          sound("aquariumClean");
        } else notify("Give the water time to settle.");
        break;
      case "view":
        if(renderer.ctx){
          renderer.setViewMode(nextView(renderer.viewMode));
          writeView(storage,renderer.viewMode);
          redraw=true; renderControls();
        }
        break;
      case "ambient": setAmbient(true); break;
      case "exit-ambient": setAmbient(false); break;
      case "mono": state.monochrome = !state.monochrome; changed(null); break;
      case "motion": setPaused(!paused); renderControls(); notify(paused ? "Motion paused; life still progresses." : "Motion resumed."); break;
      case "export": exportSave(); break;
      case "import": q("import-file").click(); break;
      case "reset": if (window.confirm("Start a new aquarium? This replaces the current tank.")) replaceTank(createHabitat()); break;
      default: break;
    }
  });
  canvas.addEventListener("click", event => {
    if (ambient) {wakeAmbient();return;}
    const id = renderer.hit(event);
    if (id !== null && state.fish.some(f => f.id === id)) {
      selectedFish = id; q("inspect-details").open = true;
      redraw = true; renderControls(); sound("aquariumTap");
    } else dropFood(renderer.coordinates(event).x);
  });
  root.addEventListener("keydown", event => {if(ambient)wakeAmbient();if (event.key === "Escape" && ambient) setAmbient(false);});
  for(const name of ["pointermove","pointerdown","focusin"])root.addEventListener(name,()=>{if(ambient)wakeAmbient();});
  document.addEventListener("fullscreenchange",()=>{
    if(document.fullscreenElement===root)fullscreenOwned=true;
    else if(fullscreenOwned){fullscreenOwned=false;if(ambient)setAmbient(false);}
  });
  q("fish-list").addEventListener("change", () => { selectedFish = Number(q("fish-list").value); renderControls(); redraw = true; });
  q("rename-form").addEventListener("submit", event => {
    event.preventDefault();
    if (renameFish(state, selectedFish, q("name").value)) changed("Creature named.");
  });
  q("import-file").addEventListener("change", () => { const file = q("import-file").files?.[0]; q("import-file").value = ""; void importSave(file); });

  function scheduleFrame(){
    if(!stopped&&!document.hidden&&raf===null)raf=window.requestAnimationFrame(frame)??0;
  }
  function cancelFrame(){
    if(raf!==null)window.cancelAnimationFrame?.(raf);
    raf=null;frameTime=0;renderedAt=0;
  }
  function frame(now) {
    raf=null;
    if (stopped||document.hidden) return;
    if (!document.hidden) {
      const idle=ambient&&now-ambientInput>3500;
      if(idle!==controlsIdle){controlsIdle=idle;root.classList.toggle("aquarium-controls-idle",idle);}
      if (renderer.resize()) redraw = true;
      renderer.ambientIdle=idle;
      const interval=renderer.frameInterval();
      // Fixed bounded substeps keep food/grazing behavior stable when paint
      // is slow. Never replay uncapped elapsed time after hiding the page.
      const grid=[renderer.cols,renderer.rows,renderer.detailCols,renderer.detailRows,renderer.normalViewScale].join(":");
      if(lastGrid!==grid){motion.setGrid(renderer.cols,renderer.rows,renderer.detailCols,renderer.detailRows,renderer.normalViewScale);lastGrid=grid;}
      if (!paused && renderer.ctx && (!frameTime || now-frameTime>=25)) {
        let remaining=frameTime?Math.min(.25,(now-frameTime)/1000):0;
        do {
          const dt=Math.min(.05,remaining);
          if(motion.step(state,dt,simTime(state)))dirty=true;
          remaining-=dt;
        }while(remaining>1e-6);
        frameTime=now;
      }
      if (redraw || (!paused && now-renderedAt>=interval)) {
        motion.sync(state);
        const start=performance.now();
        renderer.draw(state,motion,!ambient&&q("inspect-details").open?selectedFish:null,false,simTime(state));
        renderer.adaptRenderCost(performance.now()-start);
        renderedAt=now;redraw=false;
      }
    }
    scheduleFrame();
  }

  function adoptExternal(next) {
    state = next; dirty = false; motion = new TankMotion();lastGrid=null; motion.sync(state); redraw = true;
    renderControls(); showWarning("");
  }
  window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY || !event.newValue || protectedSave) return;
    try {
      const next = restoreHabitat(JSON.parse(event.newValue));
      if (next && next.revision > state.revision) { adoptExternal(next); notify("Tank updated from another tab."); }
    } catch { /* Keep current session. */ }
  });
  window.addEventListener("pagehide", () => { tick(true, !document.hidden); commit(); stopped = true;cancelFrame(); });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    stopped = false; frameTime = 0; tick(true, false); redraw=true;scheduleFrame();
  });
  document.addEventListener("visibilitychange", () => {
    frameTime = 0;
    if (document.hidden) { cancelFrame();tick(true, true); commit(); }
    else {tick(true, false);redraw=true;scheduleFrame();}
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(() => { redraw = true; }).observe(canvas);
  if (typeof reduced.addEventListener === "function") reduced.addEventListener("change", event => { if (event.matches) setPaused(true); });

  showWarning(saved.warning); setPaused(paused);
  changed(saved.warning || state.events[0]?.message || "Your aquarium is ready.");
  window.setInterval(() => { if (!stopped && !document.hidden) tick(); }, 1000);
  scheduleFrame();
}
