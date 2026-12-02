import { hypot2, TAU } from "./math.mjs";
import { exceedsRelativeMotion, relaxTrail } from "./repair.mjs";
import { spatialBend } from "./spatial-bend.mjs";
import { dampTentacleMotion } from "./tentacle-damping.mjs";

export class VerletChain {
  constructor({
    anchorX,
    anchorY,
    segments,
    segmentLength,
    damping = 0.988,
    gravity = 16,
    seed = 0,
    bend = 0,
    bendStiffness = 0,
    bendFrequency = 1,
    bendPhase = seed,
    tipDrag = 0,
    stabilizeMotion = false,
    maxBendAngle = Math.PI,
    bendLimitStiffness = 0.72,
    maxTotalTurn = Math.PI,
    totalTurnStiffness = 0.76,
  }) {
    this.segmentLength = segmentLength;
    this.damping = damping;
    this.gravity = gravity;
    this.seed = seed;
    this.bend = bend;
    this.bendStiffness = bendStiffness;
    this.bendFrequency = bendFrequency;
    this.bendPhase = bendPhase;
    this.tipDrag = Math.max(0, tipDrag);
    this.stabilizeMotion = stabilizeMotion;
    this.maxBendAngle = maxBendAngle;
    this.bendLimitStiffness = bendLimitStiffness;
    this.maxTotalTurn = maxTotalTurn;
    this.totalTurnStiffness = totalTurnStiffness;
    this.count = segments + 1;
    this.x = new Float32Array(this.count);
    this.y = new Float32Array(this.count);
    this.px = new Float32Array(this.count);
    this.py = new Float32Array(this.count);
    this.beforeX = new Float32Array(this.count);
    this.beforeY = new Float32Array(this.count);
    this.repairX = new Float32Array(this.count);
    this.repairY = new Float32Array(this.count);
    this.hasBefore = false;
    this.sideFactors = Float64Array.from({ length: this.count }, (_, i) =>
      0.20 + Math.pow(i / (this.count - 1), 0.72) * 0.80);

    for (let i = 0; i < this.count; i += 1) {
      const sway = Math.sin(seed * 1.73 + i * 0.58)
        * Math.min(segmentLength * 0.95, i * segmentLength * 0.036);
      const x = anchorX + sway;
      const y = anchorY + i * segmentLength;
      this.x[i] = this.px[i] = x;
      this.y[i] = this.py[i] = y;
    }
  }

  // Opt-in depth: standalone planar chains retain their original API.
  enableDepth(z = 0) {
    this.anchorZ = z;
    this.z = new Float32Array(this.count).fill(z);
    this.pz = new Float32Array(this.count).fill(z);
    this.beforeZ = new Float32Array(this.count).fill(z);
    this.repairZ = new Float32Array(this.count).fill(z);
  }

  setAnchor(x, y, z = this.anchorZ ?? 0) {
    this.x[0] = this.px[0] = x;
    this.y[0] = this.py[0] = y;
    if (this.z) {
      this.anchorZ = z;
      this.z[0] = this.pz[0] = z;
    }
  }

  translate(dx, dy) {
    for (let i = 0; i < this.count; i += 1) {
      this.x[i] += dx;
      this.px[i] += dx;
      this.y[i] += dy;
      this.py[i] += dy;
    }
  }

  scaleAround(cx, cy, factor, cz = 0) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    this.hasBefore = false;
    this.segmentLength *= factor;
    this.bend *= factor;
    if (this.z) this.anchorZ = cz + (this.anchorZ - cz) * factor;
    for (let i = 0; i < this.count; i += 1) {
      this.x[i] = cx + (this.x[i] - cx) * factor;
      this.y[i] = cy + (this.y[i] - cy) * factor;
      this.px[i] = cx + (this.px[i] - cx) * factor;
      this.py[i] = cy + (this.py[i] - cy) * factor;
      if (this.z) {
        this.z[i] = cz + (this.z[i] - cz) * factor;
        this.pz[i] = cz + (this.pz[i] - cz) * factor;
      }
    }
  }

  #applyDistanceConstraints(anchorX, anchorY, reverse = false) {
    this.x[0] = anchorX;
    this.y[0] = anchorY;
    if (this.z) this.z[0] = this.anchorZ;

    for (let k = 0; k < this.count - 1; k += 1) {
      const i = reverse ? this.count - 2 - k : k;
      const j = i + 1;
      const dx = this.x[j] - this.x[i];
      const dy = this.y[j] - this.y[i];
      const dz = this.z ? this.z[j] - this.z[i] : 0;
      const distance = (this.z ? Math.hypot(dx, dy, dz) : hypot2(dx, dy)) || 0.0001;
      const error = (distance - this.segmentLength) / distance;

      if (i === 0) {
        this.x[j] -= dx * error;
        this.y[j] -= dy * error;
        if (this.z) this.z[j] -= dz * error;
      } else {
        const correctionX = dx * error * 0.5;
        const correctionY = dy * error * 0.5;
        this.x[i] += correctionX;
        this.y[i] += correctionY;
        this.x[j] -= correctionX;
        this.y[j] -= correctionY;
        if (this.z) {
          this.z[i] += dz * error * 0.5;
          this.z[j] -= dz * error * 0.5;
        }
      }
    }
  }

  #applyBendMemory() {
    if (this.bendStiffness <= 0 || this.bend === 0 || this.count < 4) return;

    for (let i = 1; i < this.count - 1; i += 1) {
      const u = i / (this.count - 1);
      const px = this.x[i - 1];
      const py = this.y[i - 1];
      const nxp = this.x[i + 1];
      const nyp = this.y[i + 1];
      const chordX = nxp - px;
      const chordY = nyp - py;
      const chord = hypot2(chordX, chordY) || 1;
      const normalX = -chordY / chord;
      const normalY = chordX / chord;
      const envelope = 0.18 + u * u * 0.82;
      const preferred = Math.sin(this.bendPhase + u * this.bendFrequency * TAU) * this.bend * envelope;
      const targetX = (px + nxp) * 0.5 + normalX * preferred;
      const targetY = (py + nyp) * 0.5 + normalY * preferred;
      const correctionX = (targetX - this.x[i]) * this.bendStiffness;
      const correctionY = (targetY - this.y[i]) * this.bendStiffness;
      this.x[i] += correctionX;
      this.y[i] += correctionY;
      if (i > 1) {
        this.x[i - 1] -= correctionX * 0.12;
        this.y[i - 1] -= correctionY * 0.12;
      }
      if (i + 1 < this.count - 1) {
        this.x[i + 1] -= correctionX * 0.12;
        this.y[i + 1] -= correctionY * 0.12;
      }
    }
  }

  #applyBendLimit() {
    if (!(this.maxBendAngle > 0 && this.maxBendAngle < Math.PI) || this.count < 3) return;

    let incoming = Math.atan2(this.y[1] - this.y[0], this.x[1] - this.x[0]);
    for (let i = 1; i < this.count - 1; i += 1) {
      const x = this.x[i];
      const y = this.y[i];
      const nextX = this.x[i + 1];
      const nextY = this.y[i + 1];
      const outgoing = Math.atan2(nextY - y, nextX - x);
      let delta = outgoing - incoming;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      if (Math.abs(delta) <= this.maxBendAngle) {
        incoming = outgoing;
        continue;
      }

      const length = hypot2(nextX - x, nextY - y) || this.segmentLength;
      const targetAngle = incoming + Math.sign(delta) * this.maxBendAngle;
      const targetX = x + Math.cos(targetAngle) * length;
      const targetY = y + Math.sin(targetAngle) * length;
      this.x[i + 1] += (targetX - nextX) * this.bendLimitStiffness;
      this.y[i + 1] += (targetY - nextY) * this.bendLimitStiffness;
      incoming = Math.atan2(this.y[i + 1] - y, this.x[i + 1] - x);
    }
    if (this.z) for (let i = 1; i < this.count - 1; i++) {
      spatialBend(this, i, this.maxBendAngle, this.bendLimitStiffness);
    }
  }

  #limitVelocityHistory() {
    const maxDisplacement = this.segmentLength * 1.4;
    for (let i = 1; i < this.count; i += 1) {
      const dx = this.x[i] - this.px[i];
      const dy = this.y[i] - this.py[i];
      const dz = this.z ? this.z[i] - this.pz[i] : 0;
      const distance = this.z ? Math.hypot(dx, dy, dz) : hypot2(dx, dy);
      if (!(distance > maxDisplacement)) continue;
      const scale = maxDisplacement / distance;
      this.px[i] = this.x[i] - dx * scale;
      this.py[i] = this.y[i] - dy * scale;
      if (this.z) this.pz[i] = this.z[i] - dz * scale;
    }
  }

  #applyTotalTurnLimit() {
    if (!(this.maxTotalTurn > 0 && this.maxTotalTurn < TAU) || this.count < 4) return;

    let previousAngle = Math.atan2(this.y[1] - this.y[0], this.x[1] - this.x[0]);
    let cumulative = 0;

    for (let i = 1; i < this.count - 1; i += 1) {
      const x = this.x[i];
      const y = this.y[i];
      const nextX = this.x[i + 1];
      const nextY = this.y[i + 1];
      let angle = Math.atan2(nextY - y, nextX - x);
      let delta = angle - previousAngle;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;

      const proposed = cumulative + delta;
      if (Math.abs(proposed) > this.maxTotalTurn) {
        const remaining = Math.sign(proposed) * this.maxTotalTurn - cumulative;
        const targetAngle = previousAngle + remaining;
        const length = hypot2(nextX - x, nextY - y) || this.segmentLength;
        const targetX = x + Math.cos(targetAngle) * length;
        const targetY = y + Math.sin(targetAngle) * length;
        this.x[i + 1] += (targetX - nextX) * this.totalTurnStiffness;
        this.y[i + 1] += (targetY - nextY) * this.totalTurnStiffness;

        angle = Math.atan2(this.y[i + 1] - y, this.x[i + 1] - x);
        delta = angle - previousAngle;
        while (delta > Math.PI) delta -= TAU;
        while (delta < -Math.PI) delta += TAU;
      }

      cumulative += delta;
      previousAngle = angle;
    }
  }

  step(dt, anchorX, anchorY, forceAt, iterations = 4, anchorZ = this.anchorZ ?? 0) {
    this.stepDt = dt;
    this.beforeX.set(this.x);
    this.beforeY.set(this.y);
    if (this.z) this.beforeZ.set(this.z);
    this.hasBefore = true;
    this.setAnchor(anchorX, anchorY, anchorZ);
    const dt2 = dt * dt;
    this.lastSkipped = 0; this.lastRepair = false;

    for (let i = 1; i < this.count; i += 1) {
      const x = this.x[i];
      const y = this.y[i];
      const along = i / (this.count - 1);
      const retention = Math.max(0.90, this.damping - this.tipDrag * along * along);
      let vx = (x - this.px[i]) * retention;
      let vy = (y - this.py[i]) * retention;
      let vz = this.z ? (this.z[i] - this.pz[i]) * retention : 0;
      const displacement = this.z ? Math.hypot(vx, vy, vz) : hypot2(vx, vy);
      const maxDisplacement = this.segmentLength * 1.4;
      if (displacement > maxDisplacement) {
        const scale = maxDisplacement / displacement;
        vx *= scale;
        vy *= scale;
        vz *= scale;
      }
      const force = forceAt(x, y, along);
      this.px[i] = x;
      this.py[i] = y;
      this.x[i] = x + vx + force.x * dt2;
      this.y[i] = y + vy + (force.y + this.gravity) * dt2;
      if (this.z) {
        this.pz[i] = this.z[i];
        this.z[i] += vz + (force.z ?? 0) * dt2;
      }
    }

    for (let n = 0; n < iterations; n += 1) {
      this.#applyDistanceConstraints(anchorX, anchorY, this.stabilizeMotion && n % 2 === 1);
      if (n < 2) this.#applyBendMemory();
      if (n < 3) this.#applyBendLimit();
      if (n < 3) this.#applyTotalTurnLimit();
      // Only omit remaining distance-only passes on a nearly exact pose.
      // The final angular passes and all emergency repairs still run.
      if (n === 2 && iterations > 3 && this.maxConstraintError() < Math.min(0.015, this.segmentLength * 0.005)
        && !this.#badCurvature(true)) {
        this.lastSkipped = iterations - n - 1;
        break;
      }
    }

    // Re-tighten after angular corrections so the anti-loop constraints never
    // create elastic-looking segment stretch.
    this.#applyDistanceConstraints(anchorX, anchorY);
    this.#applyBendLimit();
    this.#applyTotalTurnLimit();
    this.#applyDistanceConstraints(anchorX, anchorY, this.stabilizeMotion);
    this.x[0] = anchorX;
    this.y[0] = anchorY;
    // Filter the accepted displacement, including high-frequency velocity
    // introduced by position projections. Never smooth the geometry itself.
    if (this.stabilizeMotion) dampTentacleMotion(this, dt);
    this.#limitVelocityHistory();
  }

  #projectTrailEnvelope(anchorX, anchorY, rise, side, drop) {
    let clipped = false;
    for (let i = 1; i < this.count; i += 1) {
      const along = i / (this.count - 1);
      const minY = anchorY - rise * (0.42 + along * 0.58);
      const maxY = anchorY + drop * (0.12 + along * 0.88);
      const allowedSide = side * this.sideFactors[i];
      let x = this.x[i];
      let y = this.y[i];

      // Ignore Float32 rounding at the boundary; tiny numerical noise is not a collision.
      if (y < minY - 0.001) y = minY;
      if (y > maxY + 0.001) y = maxY;
      const dx = x - anchorX;
      if (Math.abs(dx) > allowedSide + 0.001) x = anchorX + Math.sign(dx) * allowedSide;

      if (x !== this.x[i] || y !== this.y[i]) {
        this.x[i] = x;
        this.y[i] = y;
        clipped = true;
      }
    }
    return clipped;
  }

  #badCurvature(strict = false) {
    const bendLimit = this.maxBendAngle + (strict ? 0 : 0.15);
    const totalLimit = this.maxTotalTurn + (strict ? 0 : 0.20);
    if (bendLimit >= Math.PI && totalLimit >= TAU) return false;
    let total = 0;
    for (let i = 1; i < this.count - 1; i += 1) {
      const ax = this.x[i] - this.x[i - 1], ay = this.y[i] - this.y[i - 1];
      const bx = this.x[i + 1] - this.x[i], by = this.y[i + 1] - this.y[i];
      const turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
      if (!Number.isFinite(turn) || Math.abs(turn) > bendLimit
        || (this.z && bendLimit < Math.PI && spatialBend(this, i, bendLimit))) return true;
      total += turn;
      if (Math.abs(total) > totalLimit) return true;
    }
    return false;
  }

  #retainRepairMotion() {
    // Keep a damped version of the accepted motion, not the rejected impulse.
    // Limit the retained displacement rather than turning every repair into
    // a complete stop.
    for (let i = 1; i < this.count; i += 1) {
      const vx = this.x[i] - this.beforeX[i];
      const vy = this.y[i] - this.beforeY[i];
      this.px[i] = this.x[i] - vx * 0.55;
      this.py[i] = this.y[i] - vy * 0.55;
      if (this.z) this.pz[i] = this.z[i] - (this.z[i] - this.beforeZ[i]) * 0.55;
    }
    if (this.stabilizeMotion) dampTentacleMotion(this, this.stepDt ?? 1 / 60);
    this.#limitVelocityHistory();
  }

  #validTrail(anchorX, anchorY, rise, side, drop, errorLimit) {
    const error = this.maxConstraintError();
    if (!Number.isFinite(error) || error > errorLimit) return false;
    if (this.#badCurvature()) return false;
    for (let i = 1; i < this.count; i += 1) {
      const t = i / (this.count - 1);
      const x = this.x[i] - anchorX, y = this.y[i] - anchorY;
      if (!Number.isFinite(x) || !Number.isFinite(y)
        || Math.abs(x) > side * this.sideFactors[i] + 0.002
        || y < -rise * (0.42 + t * 0.58) - 0.002
        || y > drop * (0.12 + t * 0.88) + 0.002) return false;
    }
    return true;
  }

  #continuousRepair(anchorX, anchorY, rise, side, drop) {
    if (!this.hasBefore) return false;
    const dx = anchorX - this.beforeX[0], dy = anchorY - this.beforeY[0];
    const proposedX = this.repairX, proposedY = this.repairY;
    proposedX.set(this.x);
    proposedY.set(this.y);
    if (this.z) this.repairZ.set(this.z);
    const dz = this.z ? this.anchorZ - this.beforeZ[0] : 0;
    const limit = this.segmentLength * 0.65;
    const errorLimit = Math.min(0.75, this.segmentLength * 0.22);
    // Search from the previous pose toward the candidate, without turning
    // a positional repair into an impulse on the next integration step.
    for (const fraction of [1, 0.5, 0.25, 0.125, 0.0625]) {
      for (let i = 0; i < this.count; i += 1) {
        const x = this.beforeX[i] + dx, y = this.beforeY[i] + dy;
        const sx = proposedX[i] - x, sy = proposedY[i] - y;
        const z = this.z ? this.beforeZ[i] + dz : 0;
        const sz = this.z ? this.repairZ[i] - z : 0;
        const distance = this.z ? Math.hypot(sx, sy, sz) : hypot2(sx, sy);
        const scale = Number.isFinite(distance) ? Math.min(fraction, limit / (distance || 1)) : 0;
        this.x[i] = scale ? x + sx * scale : x;
        this.y[i] = scale ? y + sy * scale : y;
        if (this.z) this.z[i] = scale ? z + sz * scale : z;
      }
      if (fraction > 0) {
        for (let n = 0; n < 4; n += 1) {
          this.#applyDistanceConstraints(anchorX, anchorY);
          this.#applyBendLimit();
          this.#applyTotalTurnLimit();
          this.#applyDistanceConstraints(anchorX, anchorY);
          this.#projectTrailEnvelope(anchorX, anchorY, rise, side, drop);
        }
      }
      if (!this.#validTrail(anchorX, anchorY, rise, side, drop, errorLimit)) continue;
      let largest = 0;
      for (let i = 1; i < this.count; i += 1) {
        largest = Math.max(largest, Math.hypot(this.x[i] - this.beforeX[i] - dx,
          this.y[i] - this.beforeY[i] - dy, this.z ? this.z[i] - this.beforeZ[i] - dz : 0));
      }
      if (largest > limit * 1.2) continue;
      this.#retainRepairMotion();
      return true;
    }
    if (relaxTrail(this, anchorX, anchorY, () => this.#validTrail(anchorX, anchorY, rise, side, drop, 0.75))) {
      this.#retainRepairMotion();
      return true;
    }
    return false;
  }

  #settleTrail(anchorX, anchorY, side) {
    // Last-resort recovery: rebuild a hanging S-curve with exact segment
    // lengths and discard the unstable Verlet history.
    this.x[0] = anchorX;
    this.y[0] = anchorY;
    if (this.z) this.z.fill(this.anchorZ);
    const amplitude = Math.min(side * 0.15, this.segmentLength * 2.5,
      this.segmentLength * (this.count - 1) * 0.06);
    const phase = (this.seed * 1.73) % TAU;

    for (let i = 1; i < this.count; i += 1) {
      const along = i / (this.count - 1);
      const wave = Math.sin(along * Math.PI * 1.55 + phase) * Math.sin(Math.PI * along);
      const targetX = anchorX + amplitude * wave;
      let dx = targetX - this.x[i - 1];
      dx = Math.max(-this.segmentLength * 0.65, Math.min(this.segmentLength * 0.65, dx));
      const dy = Math.sqrt(Math.max(
        0.0001,
        this.segmentLength * this.segmentLength - dx * dx,
      ));
      this.x[i] = this.x[i - 1] + dx;
      this.y[i] = this.y[i - 1] + dy;
    }

    for (let i = 0; i < this.count; i += 1) {
      this.px[i] = this.x[i];
      this.py[i] = this.y[i];
      if (this.z) this.pz[i] = this.z[i];
    }
  }

  clipTrailEnvelope(anchorX, anchorY, { maxRise, maxSide, maxDrop } = {}) {
    const rise = Math.max(this.segmentLength * 1.5, maxRise ?? this.segmentLength * 4);
    const side = Math.max(this.segmentLength * 3, maxSide ?? this.segmentLength * (this.count - 1) * 0.76);
    const drop = Math.max(this.segmentLength * 4, maxDrop ?? this.segmentLength * (this.count - 1) * 1.05);
    const clipped = this.#projectTrailEnvelope(anchorX, anchorY, rise, side, drop);
    let error = this.maxConstraintError();

    // Also catch a strained chain that is technically still inside the visual
    // envelope. That is how a nearly straight strand can hide enormous spring
    // energy without looking out of bounds yet.
    const excessiveMotion = exceedsRelativeMotion(this, anchorX, anchorY, 1.5);
    const needsRepair = clipped || excessiveMotion || !Number.isFinite(error) || error > 0.75 || this.#badCurvature();
    this.lastRepair = needsRepair;
    if (needsRepair) {
      // Alternate the two simple, stable constraints. Do not run bend-memory or
      // total-turn corrections here: on a heavily clipped chain those angular
      // solvers can amplify the correction and create the billion-pixel blowup.
      for (let n = 0; n < 16; n += 1) {
        this.#applyDistanceConstraints(anchorX, anchorY, this.stabilizeMotion && n % 2 === 1);
        this.#projectTrailEnvelope(anchorX, anchorY, rise, side, drop);
      }

      error = this.maxConstraintError();
      const repairLimit = Math.min(0.75, this.segmentLength * 0.16);
      // Length alone cannot certify a repaired pose: a clipped chain may
      // have nearly exact lengths but a sharp fold. Reject that pose rather
      // than applying angular projections to a heavily strained candidate.
      const badCurvature = this.#badCurvature();
      const repairJump = excessiveMotion || exceedsRelativeMotion(this, anchorX, anchorY, 0.8);
      if (!Number.isFinite(error) || error > repairLimit || badCurvature || repairJump) {
        if (!this.#continuousRepair(anchorX, anchorY, rise, side, drop)) {
          this.#settleTrail(anchorX, anchorY, side);
        }
      } else if (this.hasBefore) {
        this.#retainRepairMotion();
      } else {
        // A caller without a previous step cannot supply reliable momentum.
        this.px.set(this.x);
        this.py.set(this.y);
        if (this.z) this.pz.set(this.z);
      }
    }

    this.x[0] = this.px[0] = anchorX;
    this.y[0] = this.py[0] = anchorY;
    if (this.z) this.z[0] = this.pz[0] = this.anchorZ;
    this.hasBefore = false;
    return clipped;
  }

  maxConstraintError() {
    let max = 0;
    for (let i = 0; i < this.count - 1; i += 1) {
      const dx = this.x[i + 1] - this.x[i], dy = this.y[i + 1] - this.y[i];
      const distance = this.z ? Math.hypot(dx, dy, this.z[i + 1] - this.z[i]) : hypot2(dx, dy);
      max = Math.max(max, Math.abs(distance - this.segmentLength));
    }
    return max;
  }

  maxTurnAngle() {
    let max = 0;
    for (let i = 1; i < this.count - 1; i += 1) {
      const incoming = Math.atan2(this.y[i] - this.y[i - 1], this.x[i] - this.x[i - 1]);
      const outgoing = Math.atan2(this.y[i + 1] - this.y[i], this.x[i + 1] - this.x[i]);
      let delta = outgoing - incoming;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      max = Math.max(max, Math.abs(delta));
    }
    return max;
  }

  signedTurn() {
    let total = 0;
    for (let i = 1; i < this.count - 1; i += 1) {
      const incoming = Math.atan2(this.y[i] - this.y[i - 1], this.x[i] - this.x[i - 1]);
      const outgoing = Math.atan2(this.y[i + 1] - this.y[i], this.x[i + 1] - this.x[i]);
      let delta = outgoing - incoming;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      total += delta;
    }
    return total;
  }
}
