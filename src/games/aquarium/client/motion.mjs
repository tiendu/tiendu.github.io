import { SPECIES, PLANTS, stageOf, personalityOf, DAY } from "../species.mjs";
import { clamp, wantsFood, eatFood, decayFood } from "../model.mjs";
import { aquariumLight } from "../daylight.mjs";
import { sizeFactor, paceFactor } from "../genetics.mjs";
import { viewScaleFor } from "./view.mjs";
import { currentAt } from "./flow.mjs";
import { artHash, fishArt, substrateAt, sedimentMarks, algaeDeposit, biofilmDeposit } from "./art.mjs";

// Deterministic locomotion profiles affect animation only; food seeking
// and finite ecological pools retain their existing accounting.
const SWIM_STYLE = Object.freeze({
  betta:{rhythm:.38,glide:.85,burst:.16,response:2.0,stroke:1.35},
  gourami:{rhythm:.36,glide:.83,burst:.20,response:2.2,stroke:1.4},
  angelfish:{rhythm:.44,glide:.86,burst:.18,response:2.3,stroke:1.7},
  guppy:{rhythm:1.30,glide:.43,burst:1.05,response:5.4,stroke:2.8},
  endler:{rhythm:1.18,glide:.66,burst:.52,response:4.3,stroke:2.9},
  neon:{rhythm:.94,glide:.78,burst:.37,response:4.0,stroke:3.0},
  chili:{rhythm:1.15,glide:.76,burst:.40,response:4.4,stroke:3.1},
  cory:{rhythm:1.15,glide:.40,burst:.80,response:4.6,stroke:2.0},
  kuhli:{rhythm:.85,glide:.56,burst:.65,response:3.6,stroke:2.8},
  shrimp:{rhythm:1.41,glide:.31,burst:1.22,response:6.0,stroke:2.1,hop:true},
  amano:{rhythm:1.30,glide:.36,burst:1.05,response:5.6,stroke:2.0,hop:true},
  crayfish:{rhythm:.75,glide:.44,burst:.65,response:4.0,stroke:1.8},
  snail:{rhythm:.22,glide:.85,burst:.08,response:1.7,stroke:.65},
  ramshorn:{rhythm:.24,glide:.85,burst:.08,response:1.7,stroke:.65},
  oto:{rhythm:.82,glide:.45,burst:.70,response:4.2,stroke:2.0},
  hillstream:{rhythm:.64,glide:.55,burst:.52,response:3.5,stroke:1.9},
});
const DEFAULT_SWIM=Object.freeze({rhythm:.50,glide:.8,burst:.25,response:3.3,stroke:2});
export function swimProfile(species,time,phase=0){
  const style=SWIM_STYLE[species]??DEFAULT_SWIM;
  const pulse=(.5+.5*Math.sin(time*style.rhythm+phase))**4;
  return {cruise:style.glide+style.burst*pulse,response:style.response,stroke:style.stroke,
    hop:style.hop?Math.max(0,pulse-.72)*.20:0};
}

export const MAX_VISIBLE_WASTE = 48;
const wasteDelay = id => 3 + artHash(id * 19) * 9;

export function fishBand(species) {
  const layer = SPECIES[species].layer;
  return layer === "bottom" ? [0.72, 0.91] : layer === "upper" ? [0.13, 0.53] : [0.20, 0.75];
}

// The index is built from the immutable step snapshot. Keep resident order
// stable for deterministic mate/territory decisions and separation forces.
export class NeighborGrid {
  constructor(fish,positions,cell=.22){
    this.cell=cell;this.buckets=new Map();this.maxW=0;this.maxH=0;this.positions=positions;
    for(let i=0;i<fish.length;i++){
      const f=fish[i],p=positions.get(f.id),key=this.key(Math.floor(p.x/cell),Math.floor(p.y/cell));
      if(!this.buckets.has(key))this.buckets.set(key,[]);
      this.buckets.get(key).push({f,i});
      this.maxW=Math.max(this.maxW,p.w);this.maxH=Math.max(this.maxH,p.h);
    }
  }
  key(x,y){return x+","+y;}
  query(x,y,rx,ry){
    const rows=[];
    for(let iy=Math.floor((y-ry)/this.cell);iy<=Math.floor((y+ry)/this.cell);iy++)
      for(let ix=Math.floor((x-rx)/this.cell);ix<=Math.floor((x+rx)/this.cell);ix++){
        for(const entry of this.buckets.get(this.key(ix,iy))??[]){
          const p=this.positions.get(entry.f.id);
          if(Math.abs(p.x-x)<=rx&&Math.abs(p.y-y)<=ry)rows.push(entry);
        }
      }
    return rows.sort((a,b)=>a.i-b.i).map(entry=>entry.f);
  }
}

export class TankMotion {
  constructor() {
    this.fish = new Map();
    this.food = new Map();
    this.waste = [];
    this.grazed = [];
    this.lastCleanAt = null;
    this.schools = new Map();
    this.elapsed = 0;
    this.cols = 100;
    this.rows = 28;
    this.detailCols = 270;
    this.detailRows = 85;
    this.viewScale = 1;
    this.light = { level: 1, phase: "Day" };
  }

  setGrid(cols, rows, detailCols = Math.floor(cols * 2.7), detailRows = Math.floor(rows * 3.05), normalScale = viewScaleFor(detailCols*3.1)) {
    if (cols > 0 && rows > 0 && detailCols > 0 && detailRows > 0) {
      this.cols = cols; this.rows = rows;
      this.detailCols = detailCols; this.detailRows = detailRows;
      // Always use the Normal projection for locomotion footprints.
      // Toggling the camera must not alter schooling or feeding trajectories.
      this.viewScale=normalScale;
      for(const p of this.fish.values())p.viewScale=this.viewScale;
    }
  }

  sync(state) {
    const cleanedAt = state.habitat?.lastCleanAt ?? null;
    if (this.lastCleanAt !== null && cleanedAt !== this.lastCleanAt) {
      // Sync also runs when motion is paused. Cleaning clears visible waste
      // immediately, while the actual detritus pool is reduced by cleanEcology.
      this.waste.length = 0;
      this.grazed.length = 0;
      for (const [id, p] of this.fish) {
        p.nextWasteAt = this.elapsed + wasteDelay(id);
        p.forage = null;
        p.nibbleUntil = 0;
      }
    }
    this.lastCleanAt = cleanedAt;
    const ids = new Set(state.fish.map(f => f.id));
    for (const id of this.fish.keys()) if (!ids.has(id)) this.fish.delete(id);
    for (const f of state.fish) {
      if (this.fish.has(f.id)) continue;
      const [low, high] = fishBand(f.species);
      this.fish.set(f.id, { x: clamp(f.x, 0.08, 0.92), y: clamp(f.y, low, high),
        dir: f.dir, intentDir:f.dir, viewScale:this.viewScale??1, meals: 0, forage: null, nibbleUntil: 0, nextWasteAt: this.elapsed + wasteDelay(f.id), wasteCount: 0, phase: f.id * 1.73, tail: f.id * 1.73, finPhase:f.id*.91, turn: 0, vx: 0, vy: 0, z: 0.2 + (Math.sin(f.id * 12.3) + 1) * 0.3, behavior: "Swimming" });
    }
    const pellets = new Set(state.food.map(f => f.id));
    for (const id of this.food.keys()) if (!pellets.has(id)) this.food.delete(id);
    for (const f of state.food) {
      if (!this.food.has(f.id)) this.food.set(f.id, { x: f.x, y: 0.10, resting: 0, drift: Math.sin(f.id * 2.3) * 0.008 });
    }
  }

  // These are illustrative particles, not a second source of pollution.
  // The hourly ecology and food-consumption/decay functions own all accounting.
  dropWaste(x, y, seed, kind = "fish") {
    if (this.waste.length >= MAX_VISIBLE_WASTE) return;
    this.waste.push({ x: clamp(x, 0.03, 0.97), y: clamp(y, 0.06, 0.96),
      kind, seed, drift: (artHash(seed) - 0.5) * 0.008, resting: 0 });
  }

  stepWaste(state, dt) {
    const terrainSeed = (Math.floor(state.createdAt / 1000) % 101) / 11;
    for (const particle of this.waste) {
      const ground = (substrateAt(Math.round(particle.x * (this.cols - 1)), this.cols, this.rows, terrainSeed) - 1) / Math.max(1, this.rows - 1);
      const bottom = Math.max(0, ground);
      if (particle.y >= bottom || particle.resting > 0) {
        // On landing the particle merges into the substrate, which is
        // rendered from the persisted detritus pool even after a reload.
        particle.y = bottom;
        particle.resting += dt;
      } else {
        particle.x = clamp(particle.x + (particle.drift + currentAt(particle.x, particle.y, this.elapsed).x) * dt, 0.03, 0.97);
        particle.y = Math.min(bottom, particle.y + dt * (0.060 + artHash(particle.seed + 1) * 0.025));
      }
    }
    this.waste = this.waste.filter(p => p.resting < 4);
    for (const f of state.fish) {
      const pos = this.fish.get(f.id);
      if (!pos || this.elapsed < pos.nextWasteAt) continue;
      const seed = f.id * 31 + ++pos.wasteCount * 73;
      const mass = clamp(SPECIES[f.species].load * sizeFactor(f), 0.45, 1.8);
      // Larger, well-fed residents produce a slightly more frequent visual
      // cue; stagger schedules so a school never drops waste all at once.
      pos.nextWasteAt = this.elapsed + (15 + artHash(seed) * 13) / mass * (0.8 + f.hunger / 100 * 0.7);
      this.dropWaste(pos.x - pos.dir * (stageOf(f) === 2 ? 0.035 : 0.022), pos.y + 0.043, seed);
    }
  }

  // Animate an actual hourly meal, never invent additional food/health.
  // One bounded job per resident; offline and paused simulation need no jobs.
  noteMeal({ id, algae=0, detritus=0, biofilm=0 }) {
    const p=this.fish.get(id);
    const portions=[["detritus",detritus],["algae",algae],["biofilm",biofilm]].filter(([,n])=>n>0);
    if(!p||!portions.length)return;
    let pick=artHash(id*31+ ++p.meals*19)*portions.reduce((sum,[,n])=>sum+n,0);
    const first=portions.findIndex(([,n])=>(pick-=n)<0);
    const head=portions.splice(first<0?portions.length-1:first,1)[0];
    p.forage={kinds:[head,...portions].map(([k])=>k),expires:this.elapsed+20,target:null,nextSearch:this.elapsed};
  }

  isGrazed(kind, x) {
    return this.grazed.some(p => p.kind === kind && p.until > this.elapsed && Math.abs(p.x - x) <= p.radius);
  }

  substrateTarget(state, kind, col) {
    const seed = (Math.floor(state.createdAt / 1000) % 101) / 11;
    const x = col / Math.max(1, this.cols - 1);
    if (this.isGrazed(kind, x)) return null;
    const marks = kind === "detritus" ? sedimentMarks(col, state.ecology.detritus, seed) : null;
    if (marks ? !(marks.top || marks.above || marks.buried) : !(kind==="biofilm"?biofilmDeposit(col,state.ecology.biofilm,seed):algaeDeposit(col,state.ecology.algae,seed))) return null;
    return { kind, x, y: clamp((substrateAt(col, this.cols, this.rows, seed) - 1) / Math.max(1, this.rows - 1), 0.11, 0.94) };
  }

  findForageTarget(state, p) {
    for (const kind of p.forage.kinds) {
      let best = null, nearest = Infinity;
      // Settled crumbs and organic waste are edible detritus cues. Ignore
      // fresh falling particles, and prefer nearby debris that can be reached.
      if (kind === "detritus") for (const particle of this.waste) {
        if (particle.resting <= 0 || particle.resting >= 3.2) continue;
        const distance = Math.hypot(particle.x - p.x, particle.y - p.y);
        if (distance < nearest && distance < 0.12) {
          nearest = distance;
          best = { kind, particle, x: particle.x, y: particle.y };
        }
      }
      if (best) return best;
      // Choose the nearest marked substrate column. The renderer shares
      // the same deterministic sediment and algae layout.
      for (let col = 1; col < this.cols - 1; col++) {
        const candidate = this.substrateTarget(state, kind, col);
        if (!candidate) continue;
        const distance = Math.hypot(candidate.x - p.x, candidate.y - p.y);
        if (distance < nearest) { nearest = distance; best = candidate; }
      }
      if (best) return best;
    }
    return null;
  }

  forageTarget(state, p) {
    const job = p.forage;
    if (!job || this.elapsed >= job.expires) { p.forage = null; return null; }
    let target = job.target;
    if (target) {
      if (target.particle) {
        if (this.waste.includes(target.particle)) {
          target.x = target.particle.x;
          target.y = target.particle.y;
        } else target = null;
      } else target = this.substrateTarget(state, target.kind, Math.round(target.x * (this.cols - 1)));
    }
    if (!target && this.elapsed >= job.nextSearch) {
      target = this.findForageTarget(state, p);
      job.nextSearch = this.elapsed + 0.75;
    }
    job.target = target;
    return target;
  }

  finishForage(p, target) {
    if (target.particle) this.waste = this.waste.filter(item => item !== target.particle);
    // A small visible cleared patch fades as the distributed organic pool
    // settles again. Global sediment already reflects the real hourly meal.
    this.grazed.push({ kind: target.kind, x: target.x, radius: 1.2 / Math.max(1, this.cols - 1), until: this.elapsed + 18 });
    if (this.grazed.length > MAX_VISIBLE_WASTE) this.grazed.shift();
    p.forage = null;
    p.nibbleKind = target.kind;
    p.nibbleUntil = this.elapsed + 1.25;
  }

  schoolTargets(state, dt) {
    const result = new Map();
    for (const species of Object.keys(SPECIES)) {
      if (!SPECIES[species].school) continue;
      const members = state.fish.filter(f => f.species === species).sort((a, b) => a.id - b.id);
      if (members.length < 2) { this.schools.delete(species); continue; }
      const points = members.map(f => this.fish.get(f.id));
      const averageX = points.reduce((sum, p) => sum + p.x, 0) / points.length;
      const averageY = points.reduce((sum, p) => sum + p.y, 0) / points.length;
      let school = this.schools.get(species);
      if (!school) {
        school = { x: averageX, y: averageY, dir: points[0].dir, phase: members[0].id * 0.13 };
        this.schools.set(species, school);
      }
      const resting = this.light.level < 0.25;
      const swim=swimProfile(species,this.elapsed,school.phase);
      const speed = SPECIES[species].speed * members.reduce((sum,f)=>sum+paceFactor(f),0)/members.length * (resting ? 0.23 : 0.76*swim.cruise);
      const shoalDepth= .50+.27*Math.sin(this.elapsed*.069+school.phase);
      // A shared cruising center leads the shoal. Formation slots are stable
      // for an individual, and turn together on either end of the aquarium.
      const footprints = members.map(f => fishArt(f, { ...this.fish.get(f.id), tail: 0, turn: 0,finPhase:undefined }));
      const slotWidth = Math.max(0.068, ...footprints.map(art => (art.width + 2) / this.detailCols));
      const slotHeight = Math.max(0.065, ...footprints.map(art => (art.height + 1) / this.detailRows));
      const columns = Math.min(5, Math.max(2, Math.floor(0.62 / slotWidth)), Math.ceil(Math.sqrt(members.length * 1.6)));
      const rows = Math.ceil(members.length / columns);
      const halfWidth = (columns - 1) * slotWidth / 2;
      const minX = 0.12 + halfWidth, maxX = 0.88 - halfWidth;
      school.x += school.dir * speed * dt;
      // Avoid a distant virtual leader when a group has scattered for food.
      school.x += (averageX - school.x) * Math.min(dt * 0.16, 1);
      if (school.x < minX) { school.x = minX; school.dir = 1; }
      if (school.x > maxX) { school.x = maxX; school.dir = -1; }
      school.y += ((resting ? 0.62 : 0.43) + Math.sin(this.elapsed * 0.21 + school.phase) * (resting ? 0.025 : 0.08) - school.y) * Math.min(dt * 0.8, 1);
      members.forEach((f, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const wave = Math.sin(this.elapsed*.34+f.id*1.41);
        const xOffset = ((col - (columns - 1) / 2) * slotWidth + wave*.012) * school.dir;
        const yOffset = (row - (rows - 1) / 2) * slotHeight + (col % 2 ? 0.024 : -0.024) + wave*.018;
        result.set(f.id, { x: clamp(school.x + xOffset, 0.07, 0.93),
          y: clamp(school.y + yOffset, 0.16, 0.84), z:clamp(shoalDepth+(row-(rows-1)/2)*.085+(artHash(f.id*81)-.5)*.13,.12,.88), dir: school.dir, speed });
      });
    }
    return result;
  }

  step(state, dt, now = Date.now()) {
    this.sync(state);
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this.elapsed += dt;
    this.grazed = this.grazed.filter(p => p.until > this.elapsed);
    this.light = aquariumLight(state, now);
    let changed = false;
    for (const [id, pellet] of this.food) {
      pellet.x = clamp(pellet.x + (pellet.drift + currentAt(pellet.x, pellet.y, this.elapsed).x) * dt, 0.06, 0.94);
      pellet.y = Math.min(0.93, pellet.y + dt * (0.042+artHash(id*13)*.014));
      if (pellet.y >= 0.93) {
        pellet.resting += dt;
        if (pellet.resting > 5) {
          if (decayFood(state, id)) {
            changed = true;
            this.dropWaste(pellet.x, pellet.y, id * 11, "food");
          }
          this.food.delete(id);
        }
      }
    }
    const schoolSlots = this.schoolTargets(state, dt);
    // Read a snapshot so separation is independent of fish iteration order.
    const previous = new Map(state.fish.map(f => {
      const p = this.fish.get(f.id);
      // Collision footprints use neutral, stable poses rather than
      // reconstructing several animated silhouettes on every motion step.
      const art = fishArt(f,{...p,tail:0,turn:0,finPhase:undefined},now);
      return [f.id, { x: p.x, y: p.y, z:p.z,w: (art.width + 2) / this.detailCols, h: art.height / this.detailRows }];
    }));
    const neighbors=new NeighborGrid(state.fish,previous);
    const woody=state.decor.filter(d=>d.species==="wood"),caves=state.decor.filter(d=>d.species==="cave"||d.species==="rock");
    const pads=state.plants.filter(a=>PLANTS[a.species].layer==="surface"),leafies=state.plants.filter(a=>PLANTS[a.species].layer==="bottom"&&a.growth>.4);
    const shelters = [
      ...state.plants.filter(p => PLANTS[p.species].layer === "bottom" && p.growth > 0.35).map(p => ({ x: p.x, y: 0.78 - p.growth * 0.16 })),
      ...state.decor.map(d => ({ x: d.x, y: 0.84 })),
    ];
    for (const f of state.fish) {
      const p = this.fish.get(f.id);
      const def = SPECIES[f.species];
      const [low, high] = fishBand(f.species);
      const stage = stageOf(f);
      const isCrawler = Boolean(def.cleaner);
      const swim=swimProfile(f.species,this.elapsed,p.phase);
      const resting = this.light.level < 0.25 && !isCrawler;
      const speed = def.speed * paceFactor(f) * (stage === 0 ? 1.12 : 1) / Math.sqrt(sizeFactor(f)) * (0.45 + f.health / 180);
      if (!def.speed) { p.y = 0.91; p.behavior = "Filtering"; p.tail += dt * 0.8; continue; }
      p.behavior = isCrawler ? "Grazing" : resting ? "Resting" : "Swimming";
      const depthTarget = schoolSlots.get(f.id)?.z ?? (.50 + .38*Math.sin(this.elapsed*.078+p.phase));
      p.z = clamp(p.z + (depthTarget-p.z)*dt*.34, .12, .88);
      let target = null, nearest = Infinity;

      if (wantsFood(f)) {
        for (const [id, pellet] of this.food) {
          if (def.layer === "bottom" && pellet.y < 0.67) continue;
          const distance = Math.hypot(pellet.x - p.x, (pellet.y - p.y) * 0.75);
          if (distance < nearest) { nearest = distance; target = { id, x: pellet.x, y: pellet.y }; }
        }
      }

      const naturalTarget = !target && (def.scavenge || def.graze || def.biofilm) ? this.forageTarget(state, p) : null;
      let desiredX, desiredY;
      if (target) {
        p.behavior = "Feeding";
        const dx = target.x - p.x, dy = target.y - p.y;
        const length = Math.max(0.025, Math.hypot(dx, dy));
        desiredX = speed * 1.65 * dx / length;
        desiredY = speed * 1.4 * dy / length;
        if (Math.abs(dx) < 0.035 && Math.abs(dy) < 0.045) {
          changed = eatFood(state, f.id, target.id) || changed;
          this.food.delete(target.id);
          target = null;
        }
      } else if (naturalTarget) {
        const dx = naturalTarget.x - p.x, dy = naturalTarget.y - p.y;
        p.behavior = naturalTarget.kind === "detritus" ? "Scavenging waste" : naturalTarget.kind === "biofilm" ? "Grazing biofilm" : "Grazing algae";
        if (Math.abs(dx) < Math.max(0.024, 1.2 / this.cols) && Math.abs(dy) < Math.max(0.04, 1.1 / this.rows)) {
          this.finishForage(p, naturalTarget);
          desiredX = desiredY = 0;
        } else {
          const distance = Math.max(0.025, Math.hypot(dx, dy));
          desiredX = speed * 1.2 * dx / distance;
          desiredY = speed * 1.2 * dy / distance;
        }
      } else if (p.nibbleUntil > this.elapsed) {
        p.behavior = p.nibbleKind === "detritus" ? "Scavenging waste" : p.nibbleKind === "biofilm" ? "Grazing biofilm" : "Grazing algae";
        desiredX = desiredY = 0;
      } else {
        const slot = schoolSlots.get(f.id);
        if (slot) {
          p.behavior = resting ? "Resting" : "Schooling";
          desiredX = clamp(slot.dir * slot.speed + (slot.x - p.x) * 1.35, -speed * 1.65, speed * 1.65);
          desiredY = (slot.y - p.y) * 1.55;
        } else {
          if (p.x < 0.08) p.intentDir = 1;
          else if (p.x > 0.92) p.intentDir = -1;
          else if(p.x>.13&&p.x<.87&&Math.abs(p.vx)>.008)p.intentDir=p.dir;
          desiredX = speed * (p.intentDir??p.dir) * (resting ? 0.20 : swim.cruise);
          const preferred = resting ? Math.min(0.87, high + 0.10)
            : low + (high - low) * (0.40 + 0.30 * Math.sin(this.elapsed * 0.42 + p.phase));
          desiredY = (preferred - p.y) * (resting ? 0.28 : 0.42);
          const pause=(f.species==="betta"||f.species==="angelfish"||f.species==="gourami")&&Math.sin(this.elapsed*.41+p.phase)<-.76;
          if(pause&&!resting){desiredX*=.24;desiredY*=.52;p.behavior="Hovering";}
          // Scavengers spend longer near rocks and plants when a biofilm is
          // established; the actual food-chain accounting is hourly.
          if (isCrawler) {
            desiredY += (0.88 - p.y) * 0.45;
            if (state.ecology.algae > 10 && Math.sin(this.elapsed * 0.75 + p.phase) > 0.55) desiredX *= 0.30;
          }
        }
        const trait = personalityOf(f);
        const pulse = Math.sin(this.elapsed * 0.26 + p.phase);
        const near = neighbors.query(p.x,p.y,.26,.26).filter(other => other.id !== f.id && Math.hypot(previous.get(other.id).x - p.x, previous.get(other.id).y - p.y) < 0.26);
        const eligible = other => other.species === f.species && other.sex !== f.sex && stageOf(other) === 2 && other.health >= 85 && other.hunger <= 55 && now - other.lastBredAt >= def.breedDays * DAY;
        const mate = !resting && def.breedDays && stage === 2 && f.health >= 85 && f.hunger <= 55 && now - f.lastBredAt >= def.breedDays * DAY && near.find(eligible);
        const intruder = !resting && trait === 3 && !def.school && def.layer !== "bottom" && pulse > 0.6 && near.find(o => o.species === f.species);
        const refuge = shelters.reduce((best, s) => !best || Math.abs(s.x - p.x) < Math.abs(best.x - p.x) ? s : best, null);
        const hiding = trait === 0 && !isCrawler && (pulse > 0.55 || near.some(o => SPECIES[o.species].load > def.load * 1.6));
        let interest = null;
        if (refuge && (resting || hiding || (trait === 1 && pulse > 0.65 && !slot) || (f.species === "kuhli" && pulse > 0.1))) {
          interest = { x: refuge.x, y: clamp(refuge.y, Math.max(0.12, low), Math.min(0.88, high + 0.10)) };
          p.behavior = resting ? "Resting" : hiding || f.species === "kuhli" ? "Hiding" : "Exploring";
        } else if (mate && pulse > 0.20) {
          interest = previous.get(mate.id); p.behavior = "Courting";
        } else if (intruder) {
          interest = previous.get(intruder.id); p.behavior = "Chasing";
        }
        // Habitat interactions are visual movement only. Real feeding jobs
        // above always take precedence; no additional nutrients are granted.
        if ((!interest || p.behavior==="Exploring" || (f.species==="kuhli"&&p.behavior==="Hiding")) && !resting && pulse > -.15) {
          const closest = (items) => items.reduce((best,a)=>!best||Math.abs(a.x-p.x)<Math.abs(best.x-p.x)?a:best,null);
          const wood = closest(woody);
          const cave = closest(caves);
          const pad = closest(pads);
          const leafy = closest(leafies);
          if(f.species==="hillstream"&&cave){
            interest={x:cave.x,y:.80};p.behavior="On rock";
          }else if(f.species==="crayfish"&&(cave||wood)){
            interest={x:(cave||wood).x,y:.88};p.behavior="Foraging";
          }else if((f.species==="shrimp"||f.species==="amano")&&wood){
            interest={x:wood.x+.037*Math.sin(this.elapsed*.27+p.phase),y:.75+.045*Math.sin(this.elapsed*.22+p.phase)};
            p.behavior="Climbing wood";
          }else if((f.species==="snail"||f.species==="ramshorn")&&pulse>.40){
            interest={x:p.phase%2>1?.075:.925,y:.36+.18*Math.sin(this.elapsed*.10+p.phase)};
            p.behavior="On glass";
          }else if(f.species==="kuhli"&&cave){
            interest={x:cave.x,y:.85};p.behavior="Sheltering";
          }else if(f.species==="betta"&&pad){
            interest={x:pad.x,y:.17+.025*Math.sin(this.elapsed*.16+p.phase)};
            p.behavior="Hovering";
          }else if(f.species==="cory"){
            interest={x:clamp(p.x+p.dir*.035,.07,.93),y:.84+.025*Math.sin(this.elapsed*.9+p.phase)};
            p.behavior="Rummaging";
          }else if(stage===0&&leafy&&!slot&&pulse>.50){
            interest={x:leafy.x,y:.63};p.behavior="Sheltering";
          }
        }
        if (interest) {
          if(p.behavior==="On glass")p.z+=(.95-p.z)*dt*.8;
          else if(p.behavior==="Sheltering"||p.behavior==="Hiding") p.z += (.22-p.z)*dt*.55;
          desiredX = clamp((interest.x - p.x) * 0.65, -speed, speed);
          desiredY = clamp((interest.y - p.y) * 0.55, -speed, speed);
          if(!resting&&!slot)desiredX*=swim.cruise;
        }
        const self=previous.get(f.id);
        for (const other of neighbors.query(p.x,p.y,(self.w+neighbors.maxW)/2+.012,(self.h+neighbors.maxH)/2+.012)) {
          if (other.id === f.id) continue;
          const q = previous.get(other.id);
          const dx = p.x - q.x, dy = p.y - q.y;
          if(Math.abs(q.z-p.z)>.24)continue;
          const radiusX = (self.w + q.w) / 2 + 0.012;
          const radiusY = (self.h + q.h) / 2 + 0.012;
          if (Math.abs(dx) < radiusX && Math.abs(dy) < radiusY) {
            const overlap = (1 - Math.abs(dx) / radiusX) * (1 - Math.abs(dy) / radiusY);
            desiredX += Math.sign(dx || Math.sin(f.id)) * overlap * speed * 0.65;
            desiredY += Math.sign(dy || Math.cos(f.id)) * overlap * 0.13;
          }
        }
        if(!resting&&swim.hop&&p.y>.68)desiredY-=swim.hop;
        if (p.x < 0.07) desiredX = Math.max(speed * 0.20, desiredX);
        if (p.x > 0.93) desiredX = Math.min(-speed * 0.20, desiredX);
      }

      const flow = currentAt(p.x, p.y, this.elapsed);
      if (!isCrawler) { desiredX += flow.x * 0.60; desiredY += flow.y * 0.5; }
      const smoothing = 1-Math.exp(-dt*(target||naturalTarget?3.3:swim.response));
      p.vx += (desiredX - p.vx) * smoothing;
      p.vy += (desiredY - p.vy) * smoothing;
      p.x = clamp(p.x + p.vx * dt, 0.055, 0.945);
      p.y = clamp(p.y + p.vy * dt, 0.11, 0.94);
      p.turn = Math.max(0, p.turn - dt * 2.5);
      if (Math.abs(p.vx) > Math.max(.003,Math.min(.012,speed*.19))) {
        const dir = p.vx < 0 ? -1 : 1;
        if (p.dir !== dir) p.turn = 1;
        p.dir = dir;
      }
      p.tail += dt * (resting ? .75+swim.stroke*.25 : swim.stroke + Math.abs(p.vx) * 26);
      p.finPhase=(p.finPhase??p.phase)+dt*(resting?.65:1.15+swim.stroke*.32+Math.abs(p.vy)*18);
    }
    if (dt > 0) this.stepWaste(state, dt);
    return changed;
  }
}
