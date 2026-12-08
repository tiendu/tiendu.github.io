import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeLinearChirp,
  buildRangeProfile,
  createSketchState,
  addHitsToSketch,
  summarizeSketch,
} from '../public/whisper/sonar-core.mjs';

const SR = 48000;

function injectEcho({ chirp, delaySamples, echoGain = 0.45, noise = 0.0 }) {
  const n = chirp.length + delaySamples + chirp.length + 2000;
  const signal = new Float32Array(n);
  const directStart = 800;
  for (let i = 0; i < chirp.length; i += 1) {
    signal[directStart + i] += chirp[i] * 0.95;
  }
  for (let i = 0; i < chirp.length; i += 1) {
    signal[directStart + delaySamples + i] += chirp[i] * echoGain;
  }
  if (noise) {
    for (let i = 0; i < signal.length; i += 1) {
      signal[i] += (Math.random() * 2 - 1) * noise;
    }
  }
  return signal;
}

test('makeLinearChirp returns the expected length', () => {
  const chirp = makeLinearChirp({ sampleRate: SR, f0: 18000, f1: 19000, durationMs: 60, gain: 0.01 });
  assert.equal(chirp.length, Math.round(SR * 0.06));
});

test('buildRangeProfile detects an injected echo near the expected range', () => {
  const chirp = makeLinearChirp({ sampleRate: SR, f0: 19000, f1: 20000, durationMs: 60, gain: 0.01 });
  const distanceM = 0.52;
  const delaySamples = Math.round((2 * distanceM / 343) * SR);
  const signal = injectEcho({ chirp, delaySamples, echoGain: 0.55, noise: 0.0005 });
  const profile = buildRangeProfile(signal, chirp, SR, { minRangeM: 0.08, maxRangeM: 1.2, threshold: 0.03 });
  assert.equal(profile.ok, true);
  assert.ok(profile.hits.length >= 1);
  const nearest = profile.hits.reduce((best, h) => Math.abs(h.rangeM - distanceM) < Math.abs(best.rangeM - distanceM) ? h : best, profile.hits[0]);
  assert.ok(Math.abs(nearest.rangeM - distanceM) < 0.08, `expected near ${distanceM}, got ${nearest.rangeM}`);
});

test('buildRangeProfile fails gracefully for weak direct path', () => {
  const chirp = makeLinearChirp({ sampleRate: SR, f0: 19000, f1: 20000, durationMs: 60, gain: 0.01 });
  const signal = new Float32Array(chirp.length * 3);
  const profile = buildRangeProfile(signal, chirp, SR, { minRangeM: 0.08, maxRangeM: 1.2, threshold: 0.03 });
  assert.equal(profile.ok, false);
});

test('addHitsToSketch paints energy into the grid', () => {
  const sketch = createSketchState({ size: 64, maxRangeM: 1.8 });
  addHitsToSketch(sketch, [{ rangeM: 0.5, score: 0.4, strength: 0.8 }], { headingRad: 0, orientationQuality: 1 });
  const summary = summarizeSketch(sketch);
  assert.equal(summary.frames, 1);
  assert.ok(summary.max > 0);
});
