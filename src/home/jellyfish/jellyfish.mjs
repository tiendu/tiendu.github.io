import { JELLY_PALETTE, SIMULATION } from "./config.mjs";
import { appendageShapeForce, fluidSensitivityFor, proceduralMotionWeight } from "./fluid.mjs";
import { clamp, invLerp, lerp, mulberry32, range, smoothstep, TAU } from "./math.mjs";
import { pulseEnvelope, pulseVelocity } from "./pulse.mjs";
import { VerletChain } from "./physics.mjs";
import { addContactForce } from "./interaction.mjs";
import { appendageFlow, PropulsionWake } from "./propulsion.mjs";
import { depthAcceleration, rootDepth } from "./depth.mjs";
import { initRibbon, ribbonDragScale, stepRibbon } from "./ribbon-surface.mjs";
import { SimulationWorkspace } from "./simulation-workspace.mjs";
import { TENTACLE_COUNT, tentacleLengthFor, tentaclePlanAt } from "./tentacles.mjs";
import { oralArmPlanAt, oralArmSizeLimit } from "./oral-arms.mjs";
import { radialPhaseFor, tentacleAngle, oralArmAngle } from "./radial-anatomy.mjs";
import { anatomicalAnchorFor } from "./geometry.mjs";
import { displacedFraction, swimmingImpulse, bellDrag, relaxTentacleLength } from "./swimming.mjs";

export function heroSizeFor(width, height) {
  const widthFactor = height < 420
    ? (width < 620 ? 0.50 : 0.265)
    : (width < 620 ? 0.47 : 0.245);
  return Math.max(1, Math.min(width * widthFactor, 296,
    oralArmSizeLimit(height, homeYFor(width, height))));
}

export function topClearanceFor(height) {
  return clamp(height * 0.055, 18, 56);
}

function homeYFor(width, height) {
  if (height < 420) return height * 0.29;
  return height * (width < 620 ? 0.28 : 0.30);
}


export class Jellyfish {
  constructor({ width, height, seed = 1, random = mulberry32(seed) }) {
    this.random = random;
    this.seed = seed;
    this.baseSize = heroSizeFor(width, height) * range(random, 0.985, 1.02);
    this.anatomyScale = clamp(this.baseSize / 250, 0.30, 1.28);
    this.aspect = range(random, 1.13, 1.19);
    this.homeX = width * 0.5;
    this.homeY = homeYFor(width, height);
    this.x = this.homeX + range(random, -width * 0.018, width * 0.018);
    this.y = this.homeY + range(random, -height * 0.018, height * 0.018);
    this.vx = range(random, -1.8, 1.8);
    this.vy = range(random, -1.2, 1.2);
    this.tilt = range(random, -0.03, 0.03);
    this.phase = random();
    this.period = range(random, 3.15, 4.35);
    this.previousPulse = pulseEnvelope(this.phase);
    this.pulse = this.previousPulse;
    this.thrust = range(random, 8.8, 11.6);
    this.settle = range(random, 1.08, 1.38);
    this.twist = range(random, 0, TAU);
    this.anatomyPhase = range(random, 0, TAU);
    this.radialPhase = radialPhaseFor(this.anatomyPhase);
    this.palette = JELLY_PALETTE;
    this.chains = [];
    this.propulsion = new PropulsionWake();
    this.#buildChains(height);
  }

  bellWidth() {
    return this.baseSize * this.aspect * (1 - 0.18 * this.pulse);
  }

  bellHeight() {
    return this.baseSize * (0.50 + 0.095 * this.pulse);
  }

  #addChain({ arm, index, armIndex = 0, tentacleIndex = 0, height }) {
    const random = this.random;
    const azimuth = arm ? oralArmAngle(this.radialPhase, armIndex)
      : tentacleAngle(this.radialPhase, tentacleIndex);
    const offset = Math.cos(azimuth) * (arm ? 0.45 : 1);
    const layer = Math.sin(azimuth) * (arm ? 0.88 : 1);
    const variation = random();
    const resolution = random();
    const plan = arm ? oralArmPlanAt(armIndex, variation, resolution)
      : tentaclePlanAt(tentacleIndex, (Math.round(50 + 26 * variation) - 50) / 26, resolution);
    const segments = plan.segments;
    const length = arm ? this.baseSize * this.aspect * plan.ratio
      : tentacleLengthFor(this.baseSize, this.aspect, height, this.homeY, plan.ratio);
    const segmentLength = length / segments;
    const armLengthBias = arm ? smoothstep(invLerp(1.20, 1.92, plan.ratio)) : 0;
    const anchor = anatomicalAnchorFor(this, { arm, azimuth });
    const expressiveTentacle = !arm && (index === 3 || index === 11);
    const hookSign = random() < 0.5 ? -1 : 1;
    const chain = new VerletChain({
      anchorX: anchor.x,
      anchorY: anchor.y,
      segments,
      segmentLength,
      damping: arm ? range(random, 0.984, 0.990) : range(random, 0.9885, 0.9925),
      stabilizeMotion: !arm,
      gravity: arm ? range(random, 7.8, 10.6) * 1.35 : range(random, 13.5, 18.0) * 0.92,
      seed: this.seed + index * 13.17,
      bend: (arm
        ? range(random, -0.65, 0.65)
        : range(random, expressiveTentacle ? 0.30 : 0.18, expressiveTentacle ? 0.56 : 0.62)
          * (random() < 0.5 ? -1 : 1)) * this.anatomyScale,
      bendStiffness: arm
        ? range(random, 0.007, 0.016)
        : range(random, expressiveTentacle ? 0.008 : 0.010, expressiveTentacle ? 0.014 : 0.020),
      bendFrequency: arm
        ? range(random, 0.52, 0.88)
        : range(random, expressiveTentacle ? 0.36 : 0.62, expressiveTentacle ? 0.52 : 0.96),
      bendPhase: range(random, 0, TAU),
      tipDrag: arm
        ? range(random, 0.002, 0.005)
        : range(random, expressiveTentacle ? 0.020 : 0.014, expressiveTentacle ? 0.026 : 0.021),
      // Oral arms stay much freer than thin tentacles, but long sheets
      // need progressively stronger protection against hairpins/self-wrapping.
      maxBendAngle: arm
        ? lerp(1.18, 0.94, armLengthBias) * range(random, 0.96, 1.04)
        : range(random, 0.43, expressiveTentacle ? 0.50 : 0.54),
      bendLimitStiffness: arm
        ? lerp(0.18, 0.28, armLengthBias) * range(random, 0.95, 1.05)
        : range(random, 0.72, 0.84),
      maxTotalTurn: arm
        ? Math.PI * lerp(1.38, 1.08, armLengthBias) * range(random, 0.97, 1.03)
        : range(random, expressiveTentacle ? 2.48 : 2.42, expressiveTentacle ? 2.68 : 2.72),
      totalTurnStiffness: arm
        ? lerp(0.14, 0.24, armLengthBias) * range(random, 0.95, 1.05)
        : range(random, 0.78, 0.88),
    });
    const item = {
      chain,
      arm,
      azimuth,
      offset,
      layer,
      phase: range(random, 0, TAU),
      forceScale: arm
        ? range(random, 0.64, 0.90)
        : range(random, expressiveTentacle ? 0.72 : 0.82, expressiveTentacle ? 0.94 : 1.18),
      lengthBias: arm ? armLengthBias : 0,
      width: arm ? range(random, 4.8, 6.2) * this.baseSize / 250
        : range(random, 0.70, 1.04) * this.anatomyScale,
      curl: range(random, -1, 1),
      bright: arm ? range(random, 0.78, 1.09) : range(random, 0.56, 1.03),
      fray: range(random, 0.5, 1),
      memoryPhase: range(random, 0, TAU),
      memoryWaves: arm
        ? range(random, 0.48, 0.82)
        : range(random, expressiveTentacle ? 0.38 : 0.55, expressiveTentacle ? 0.52 : 0.84),
      memoryStrength: (arm
        ? range(random, 2.2, 4.5)
        : range(random, expressiveTentacle ? 1.8 : 1.1, expressiveTentacle ? 2.7 : 2.5)) * this.anatomyScale,
      tipHook: (arm
        ? range(random, -4, 4) * lerp(1, 0.35, armLengthBias)
        : hookSign * range(random, expressiveTentacle ? 1.8 : 1.2, expressiveTentacle ? 3.2 : 3.4)) * this.anatomyScale,
      expressiveTentacle,
      expressiveShape: expressiveTentacle ? hookSign * 2.6 * this.anatomyScale : 0,
      twistRate: arm ? range(random, 1.35, 3.35) : 0,
      twistPhase: arm ? range(random, 0, TAU) : 0,
      ruffleLeft: arm ? range(random, 0.95, 1.72) : 0,
      ruffleRight: arm ? range(random, 0.95, 1.72) : 0,
      edgePhaseLeft: arm ? range(random, 0, TAU) : 0,
      edgePhaseRight: arm ? range(random, 0, TAU) : 0,
      branches: [],
    };
    if (arm) item.oralArmRatio = plan.ratio;
    else {
      item.tentacleTier = plan.tier;
      item.tentacleRatio = plan.ratio;
      item.bright *= plan.brightness;
      // Extra-long filaments are delicate, but still follow current changes.
      item.forceScale *= plan.response;
    }
    chain.enableDepth(rootDepth(this, item));
    this.chains.push(item);
    if (arm) initRibbon(item);
    return item;
  }

  #buildChains(height) {
    const random = this.random;
    // Preserve the seeded morphology stream and build order from version 4.
    // The old offset/layer draws are consumed but no longer drive anatomy.
    const tentacleCount = 15 + Math.floor(random() * 2);
    let index = 0;
    const addTentacle = i => {
      random(); random();
      this.#addChain({ arm: false, index: index++, tentacleIndex: i, height });
    };
    for (let i = 0; i < tentacleCount; i++) addTentacle(i);
    random(); // previous independent oral-arm azimuth
    for (let i = 0; i < 4; i++) {
      this.#addChain({ arm: true, index: index++, armIndex: i, height });
    }
    // The original extra-tentacle path consumed only one offset draw.
    for (let i = tentacleCount; i < TENTACLE_COUNT; i++) {
      random();
      this.#addChain({ arm: false, index: index++, tentacleIndex: i, height });
    }
  }

  trailLength() {
    let longest = 0;
    for (const item of this.chains) {
      longest = Math.max(longest, (item.chain.count - 1) * item.chain.segmentLength);
    }
    return longest;
  }

  resize(oldWidth, oldHeight, width, height) {
    this.simulation = null;
    // Old wake packets are in the previous viewport coordinate system.
    if (oldWidth !== width || oldHeight !== height) this.propulsion.reset();
    const sx = width / Math.max(1, oldWidth);
    const sy = height / Math.max(1, oldHeight);
    const oldX = this.x;
    const oldY = this.y;
    this.x *= sx;
    this.y *= sy;
    this.homeX = width * 0.5;
    this.homeY = homeYFor(width, height);
    const dx = this.x - oldX;
    const dy = this.y - oldY;
    for (const item of this.chains) {
      item.chain.translate(dx, dy);
      for (const branch of item.branches) branch.chain.translate(dx, dy);
    }

    const target = heroSizeFor(width, height);
    const factor = target / this.baseSize;
    if (Math.abs(factor - 1) > 0.0001) {
      for (const item of this.chains) {
        item.chain.scaleAround(this.x, this.y, factor);
        item.width *= factor;
        item.memoryStrength *= factor;
        item.tipHook *= factor;
        for (const branch of item.branches) {
          branch.chain.scaleAround(this.x, this.y, factor);
          branch.width *= factor;
        }
      }
      this.baseSize *= factor;
      this.anatomyScale = clamp(this.baseSize / 250, 0.30, 1.28);
    }
    // Restore the viewport-specific length budget after a resize, scaling
    // current and previous positions together rather than recreating chains.
    for (const item of this.chains) {
      if (item.arm) continue;
      const { chain } = item;
      const length = (chain.count - 1) * chain.segmentLength;
      const desired = tentacleLengthFor(this.baseSize, this.aspect, height,
        this.homeY, item.tentacleRatio);
      const scale = desired / length;
      if (Math.abs(scale - 1) > 0.005) chain.scaleAround(chain.x[0], chain.y[0], scale, chain.z[0]);
    }
  }

  #chainForce(item, anchor, envelope, water, time, x, y, along, dt) {
    const sensitivity = fluidSensitivityFor(item, along);
    const localFlow = water.sample(item.chain, along, x, y, sensitivity);
    const motion = proceduralMotionWeight(localFlow);
    const shape = appendageShapeForce(item, time, along, this.anatomyScale, localFlow, motion);
    const trailingBias = item.arm ? 0 : 1.5 * along * along * this.anatomyScale;
    const guard = this.#trailGuard(item, anchor, envelope, x, y, along);

    const drag = ribbonDragScale(item, along, localFlow, dt);
    return {
      x: localFlow.x * drag
        + shape * (item.arm ? 0.48 : 0.75) + guard.x,
      z: depthAcceleration(item.chain, along, x, y, localFlow, time, dt, this.anatomyScale),
      y: localFlow.y * drag + Math.max(0, -this.vy) * (item.arm ? 0.56 : 0.30) * along
        * motion + trailingBias + guard.y,
    };
  }

  #trailGuard(item, anchor, { maxRise, maxSide }, x, y, along) {
    const riseAllowance = maxRise * (0.42 + along * 0.58);
    const sideAllowance = maxSide * (0.20 + Math.pow(along, 0.72) * 0.80);
    const riseDelta = anchor.y - y;
    const sideDelta = x - anchor.x;
    const riseRatio = Math.max(0, riseDelta) / Math.max(1, riseAllowance);
    const sideRatio = Math.abs(sideDelta) / Math.max(1, sideAllowance);
    const riseSoft = smoothstep(invLerp(item.arm ? 0.72 : 0.58, 1.02, riseRatio));
    const sideSoft = smoothstep(invLerp(item.arm ? 0.74 : 0.58, 1.02, sideRatio));
    const riseExcess = Math.max(0, riseDelta - riseAllowance);
    const sideExcess = Math.max(0, Math.abs(sideDelta) - sideAllowance);

    // Apply resistance before the hard envelope. clipTrailEnvelope remains the
    // emergency boundary, but normal motion should feel like water resistance
    // rather than a chain suddenly hitting an invisible wall.
    return {
      x:
        -Math.sign(sideDelta)
        * (
          sideSoft * (item.arm ? 4.2 : 18.0)
          + Math.min(24, sideExcess * (item.arm ? 1.7 : 2.2))
        ),
      y:
        riseSoft * (item.arm ? 4.5 : 12.0)
        + Math.min(24, riseExcess * (item.arm ? 1.9 : 2.5)),
    };
  }

  step(dt, time, ocean, width, height, profile) {
    const rhythm = 1 + 0.065 * Math.sin(time * 0.083 + this.anatomyPhase);
    this.phase = (this.phase + dt / this.period * rhythm) % 1;
    const pulse = pulseEnvelope(this.phase);
    const previousPulse = this.previousPulse;
    const pulseDelta = pulseVelocity(previousPulse, pulse);
    this.previousPulse = pulse;
    this.pulse = pulse;

    const flow = ocean.sample(this.x, this.y, time, 0.13);

    // The bell is the heaviest part of the animal: current direction influences
    // its attitude, but only after a slow inertial lag. Tentacles/ribbons still
    // reveal a reversal first; the bell commits last and settles upright in calm.
    const targetTilt = clamp(flow.x * 0.032 + this.vx * 0.0035, -0.115, 0.115);
    this.tilt += (targetTilt - this.tilt) * (1 - Math.exp(-0.62 * dt));

    this.vx += flow.x * 0.030 * dt;
    this.vy += (this.settle + flow.y * 0.018) * dt;
    const impulse = swimmingImpulse(this, previousPulse, pulse, this.propulsion);
    this.vx += impulse.x;
    this.vy += impulse.y;

    const targetX = this.homeX + Math.sin(time * 0.038 + this.twist) * width * 0.032;
    const targetY = this.homeY + Math.sin(time * 0.049 + this.anatomyPhase) * height * 0.032;
    this.vx += (targetX - this.x) * 0.0080 * dt;
    this.vy += (targetY - this.y) * 0.030 * dt;

    const topClearance = topClearanceFor(height);
    const tiltLift = Math.abs(Math.sin(this.tilt)) * this.bellWidth() * 0.50;
    const minimumCenterY = this.bellHeight() + topClearance + tiltLift;
    const softCeilingY = minimumCenterY + Math.max(26, this.bellHeight() * 0.30);
    if (this.y < softCeilingY) {
      const proximity = 1 - clamp((this.y - minimumCenterY) / Math.max(1, softCeilingY - minimumCenterY), 0, 1);
      this.vy += (7 + 16 * proximity) * proximity * dt;
    }

    const dragged = bellDrag(this.vx, this.vy, flow, dt);
    this.vx = dragged.x;
    this.vy = dragged.y;
    this.vx = clamp(this.vx, -10.5, 10.5);
    this.vy = clamp(this.vy, -13.2, 9.3);
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const marginX = this.bellWidth() * 0.6;
    const minX = marginX;
    const maxX = width - marginX;
    if (this.x < minX) this.vx += (minX - this.x) * 0.06 * dt;
    if (this.x > maxX) this.vx -= (this.x - maxX) * 0.06 * dt;
    const minY = minimumCenterY;
    const maxY = Math.max(minY, height - this.trailLength() * 0.82);
    if (this.y < minY) {
      this.y = minY;
      if (this.vy < 0) this.vy = 0;
    }
    if (this.y > maxY) this.vy -= (this.y - maxY) * 0.14 * dt;

    // The same displaced-volume fraction drives impulse and shed wake.
    // Recovery uses previously shed circulation, not the direct outflow.
    this.propulsion.step(dt, this, displacedFraction(previousPulse, pulse), ocean, time);

    // Gather from one pre-integration pose, including branches. No chain
    // observes another chain's partially advanced contact geometry.
    const workspace = this.simulation ??= new SimulationWorkspace();
    const { contacts, water } = workspace.prepare(this.chains, dt, this.anatomyScale,
      ocean, this.propulsion, time, pulseDelta, flow, profile);
    for (const item of this.chains) {
      const anchor = anatomicalAnchorFor(this, item);
      if (!item.arm) {
        const nominal = tentacleLengthFor(this.baseSize, this.aspect, height, this.homeY, item.tentacleRatio)
          / (item.chain.count - 1);
        // Keep active shortening disabled while verifying passive stability.
        // A previously shortened saved strand recovers at the existing rate.
        relaxTentacleLength(item.chain, nominal, item, time, dt, false);
      }
      const chainLength = (item.chain.count - 1) * item.chain.segmentLength;
      const envelope = {
        maxRise: this.baseSize * (item.arm ? 0.15 : 0.11),
        maxSide: Math.min(chainLength * (item.arm ? 0.68 : 0.76),
          this.baseSize * (item.arm ? 0.96 : 1.14)),
        maxDrop: chainLength * 1.05,
      };
      item.chain.step(
        dt,
        anchor.x,
        anchor.y,
        (x, y, along) => addContactForce(
          this.#chainForce(item, anchor, envelope, water, time, x, y, along, dt),
          contacts, item.chain, along,
        ),
        SIMULATION.constraintIterations,
        rootDepth(this, item),
      );
      item.chain.clipTrailEnvelope(anchor.x, anchor.y, envelope);
      if (item.arm) stepRibbon(item, dt, (x, y, along) =>
        water.velocity(item.chain, along, x, y, fluidSensitivityFor(item, along)));
      if (profile) workspace.record(item.chain, profile);

      for (const branch of item.branches) {
        const i = Math.min(item.chain.count - 1, branch.anchorIndex);
        const bx = item.chain.x[i];
        const by = item.chain.y[i];
        const branchLength = (branch.chain.count - 1) * branch.chain.segmentLength;
        const maxSide = Math.min(branchLength * 0.74, this.baseSize * 0.62);
        branch.chain.step(
          dt,
          bx,
          by,
          (x, y, along) => {
            const flow = water.sample(branch.chain, along, x, y,
              lerp(0.30, branch.forceScale, along * along));
            const motion = proceduralMotionWeight(flow);
            const sideWave =
              branch.side
              * Math.sin(branch.phase + time * 0.46 + along * 6.2)
              * 4.5
              * along
              * this.anatomyScale * 0.80 * motion;
            const riseAllowance = this.baseSize * 0.13 * (0.42 + along * 0.58);
            const sideAllowance = maxSide * (0.20 + Math.pow(along, 0.72) * 0.80);
            const riseExcess = Math.max(0, by - y - riseAllowance);
            const sideDelta = x - bx;
            const sideExcess = Math.max(0, Math.abs(sideDelta) - sideAllowance);
            const shapeWeight = 1 - 0.78 * smoothstep(Math.abs(flow.x) / 4.5);
            const drag = ribbonDragScale(branch, along, flow, dt);
            return addContactForce({
              z: depthAcceleration(branch.chain, along, x, y, flow, time, dt, this.anatomyScale),
              x: flow.x * drag + (sideWave + branch.side * 5.5 * smoothstep(along) * this.anatomyScale) * shapeWeight * 0.48
                - Math.sign(sideDelta) * Math.min(28, sideExcess * 2.4),
              y: flow.y * drag + Math.max(0, -this.vy) * 0.44 * along * motion
                + Math.min(28, riseExcess * 2.6),
            }, contacts, branch.chain, along);
          },
          Math.max(4, SIMULATION.constraintIterations - 1),
          item.chain.z[i],
        );
        branch.chain.clipTrailEnvelope(bx, by, {
          maxRise: this.baseSize * 0.13,
          maxSide,
          maxDrop: branchLength * 1.05,
        });
        stepRibbon(branch, dt, (x, y, along) =>
          appendageFlow(ocean, this.propulsion, x, y, time, lerp(0.30, branch.forceScale, along * along)),
          item.surface.roll[i] + branch.side * 0.32);
        if (profile) workspace.record(branch.chain, profile);
      }
    }
    if (profile) workspace.finish(profile);
  }
}
