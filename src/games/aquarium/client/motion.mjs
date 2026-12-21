import { SPECIES, PLANTS, stageOf, personalityOf, DAY } from "../species.mjs";
import { clamp, wantsFood, eatFood, decayFood } from "../model.mjs";
import { aquariumLight } from "../daylight.mjs";
import { sizeFactor } from "../genetics.mjs";
import { currentAt } from "./flow.mjs";

export function fishBand(species) {
  const layer = SPECIES[species].layer;
  return layer === "bottom" ? [0.72, 0.91] : layer === "upper" ? [0.13, 0.53] : [0.20, 0.75];
}

export class TankMotion {
  constructor() {
    this.fish = new Map();
    this.food = new Map();
    this.schools = new Map();
    this.elapsed = 0;
    this.cols = 100;
    this.rows = 28;
    this.light = { level: 1, phase: "Day" };
  }

  setGrid(cols, rows) {
    if (cols > 0 && rows > 0) { this.cols = cols; this.rows = rows; }
  }

  sync(state) {
    const ids = new Set(state.fish.map(f => f.id));
    for (const id of this.fish.keys()) if (!ids.has(id)) this.fish.delete(id);
    for (const f of state.fish) {
      if (this.fish.has(f.id)) continue;
      const [low, high] = fishBand(f.species);
      this.fish.set(f.id, { x: clamp(f.x, 0.08, 0.92), y: clamp(f.y, low, high),
        dir: f.dir, phase: f.id * 1.73, tail: f.id * 1.73, turn: 0, vx: 0, vy: 0, z: 0.2 + (Math.sin(f.id * 12.3) + 1) * 0.3, behavior: "Swimming" });
    }
    const pellets = new Set(state.food.map(f => f.id));
    for (const id of this.food.keys()) if (!pellets.has(id)) this.food.delete(id);
    for (const f of state.food) {
      if (!this.food.has(f.id)) this.food.set(f.id, { x: f.x, y: 0.10, resting: 0, drift: Math.sin(f.id * 2.3) * 0.008 });
    }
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
      const speed = SPECIES[species].speed * (resting ? 0.23 : 0.72);
      // A shared cruising center leads the shoal. Formation slots are stable
      // for an individual, and turn together on either end of the aquarium.
      const slotWidth = Math.max(0.068, 6.7 / this.cols);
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
        const xOffset = (col - (columns - 1) / 2) * slotWidth * school.dir;
        const yOffset = (row - (rows - 1) / 2) * 0.065 + (col % 2 ? 0.024 : -0.024);
        result.set(f.id, { x: clamp(school.x + xOffset, 0.07, 0.93),
          y: clamp(school.y + yOffset, 0.16, 0.84), dir: school.dir, speed });
      });
    }
    return result;
  }

  step(state, dt, now = Date.now()) {
    this.sync(state);
    dt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    this.elapsed += dt;
    this.light = aquariumLight(state, now);
    let changed = false;
    for (const [id, pellet] of this.food) {
      pellet.x = clamp(pellet.x + (pellet.drift + currentAt(pellet.x, pellet.y, this.elapsed).x) * dt, 0.06, 0.94);
      pellet.y = Math.min(0.93, pellet.y + dt * 0.048);
      if (pellet.y >= 0.93) {
        pellet.resting += dt;
        if (pellet.resting > 5) {
          changed = decayFood(state, id) || changed;
          this.food.delete(id);
        }
      }
    }
    const schoolSlots = this.schoolTargets(state, dt);
    // Read a snapshot so separation is independent of fish iteration order.
    const previous = new Map(state.fish.map(f => {
      const p = this.fish.get(f.id);
      const lines = SPECIES[f.species].sprites[stageOf(f)];
      return [f.id, { x: p.x, y: p.y, w: (Math.max(...lines.map(line => line.length)) + 2) / this.cols, h: lines.length / this.rows }];
    }));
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
      const resting = this.light.level < 0.25 && !isCrawler;
      const speed = def.speed * (stage === 0 ? 1.12 : 1) / Math.sqrt(sizeFactor(f)) * (0.45 + f.health / 180);
      if (!def.speed) { p.y = 0.91; p.behavior = "Filtering"; p.tail += dt * 0.8; continue; }
      p.behavior = isCrawler ? "Grazing" : resting ? "Resting" : "Swimming";
      p.z = clamp(p.z + Math.sin(this.elapsed * 0.19 + p.phase) * dt * 0.009, 0.12, 0.88);
      let target = null, nearest = Infinity;

      if (wantsFood(f)) {
        for (const [id, pellet] of this.food) {
          if (def.layer === "bottom" && pellet.y < 0.67) continue;
          const distance = Math.hypot(pellet.x - p.x, (pellet.y - p.y) * 0.75);
          if (distance < nearest) { nearest = distance; target = { id, x: pellet.x, y: pellet.y }; }
        }
      }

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
      } else {
        const slot = schoolSlots.get(f.id);
        if (slot) {
          p.behavior = resting ? "Resting" : "Schooling";
          desiredX = clamp(slot.dir * slot.speed + (slot.x - p.x) * 1.35, -speed * 1.65, speed * 1.65);
          desiredY = (slot.y - p.y) * 1.55;
        } else {
          if (p.x < 0.07) p.dir = 1;
          if (p.x > 0.93) p.dir = -1;
          const rhythm = Math.sin(this.elapsed * 0.31 + p.phase);
          desiredX = speed * p.dir * (0.67 + 0.30 * rhythm) * (resting ? 0.20 : 1);
          const preferred = resting ? Math.min(0.87, high + 0.10)
            : low + (high - low) * (0.40 + 0.30 * Math.sin(this.elapsed * 0.42 + p.phase));
          desiredY = (preferred - p.y) * (resting ? 0.28 : 0.42);
          // Scavengers spend longer near rocks and plants when a biofilm is
          // established; the actual food-chain accounting is hourly.
          if (isCrawler) {
            desiredY += (0.88 - p.y) * 0.45;
            if (state.ecology.algae > 10 && Math.sin(this.elapsed * 0.75 + p.phase) > 0.55) desiredX *= 0.30;
          }
        }
        const trait = personalityOf(f);
        const pulse = Math.sin(this.elapsed * 0.26 + p.phase);
        const near = state.fish.filter(other => other.id !== f.id && Math.hypot(previous.get(other.id).x - p.x, previous.get(other.id).y - p.y) < 0.26);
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
        if (interest) {
          desiredX = clamp((interest.x - p.x) * 0.65, -speed, speed);
          desiredY = clamp((interest.y - p.y) * 0.55, -speed, speed);
        }
        for (const other of state.fish) {
          if (other.id === f.id) continue;
          const q = previous.get(other.id);
          const dx = p.x - q.x, dy = p.y - q.y;
          const self = previous.get(f.id);
          const radiusX = (self.w + q.w) / 2 + 0.012;
          const radiusY = (self.h + q.h) / 2 + 0.012;
          if (Math.abs(dx) < radiusX && Math.abs(dy) < radiusY) {
            const overlap = (1 - Math.abs(dx) / radiusX) * (1 - Math.abs(dy) / radiusY);
            desiredX += Math.sign(dx || Math.sin(f.id)) * overlap * speed * 0.65;
            desiredY += Math.sign(dy || Math.cos(f.id)) * overlap * 0.13;
          }
        }
        if (p.x < 0.07) desiredX = Math.max(speed * 0.20, desiredX);
        if (p.x > 0.93) desiredX = Math.min(-speed * 0.20, desiredX);
      }

      const flow = currentAt(p.x, p.y, this.elapsed);
      if (!isCrawler) { desiredX += flow.x * 0.60; desiredY += flow.y * 0.5; }
      const smoothing = Math.min(1, dt * 3.3);
      p.vx += (desiredX - p.vx) * smoothing;
      p.vy += (desiredY - p.vy) * smoothing;
      p.x = clamp(p.x + p.vx * dt, 0.055, 0.945);
      p.y = clamp(p.y + p.vy * dt, 0.11, 0.94);
      p.turn = Math.max(0, p.turn - dt * 3.5);
      if (Math.abs(p.vx) > 0.008) {
        const dir = p.vx < 0 ? -1 : 1;
        if (p.dir !== dir) p.turn = 1;
        p.dir = dir;
      }
      p.tail += dt * (resting ? 2.0 : 4.0 + Math.abs(p.vx) * 27);
    }
    return changed;
  }
}
