import test from "node:test";
import assert from "node:assert/strict";
import { startWaterAmbience, waterSamples } from "../client/water-ambience.mjs";

test("procedural water samples are bounded, repeatable and have a continuous loop boundary", () => {
  const samples = waterSamples(6000, 1000);
  assert.deepEqual(samples, waterSamples(6000, 1000));
  assert.equal(samples.length, 6000);
  assert.ok(samples.every(x => Number.isFinite(x) && Math.abs(x) <= 1));
  assert.ok(samples.some(x => Math.abs(x) > 0.05));
  assert.equal(samples[0], samples.at(-1));
});

test("ambience uses a single looping source, filtered signal and idempotent stop", () => {
  const nodes = [];
  const node = () => {
    const instance = { connections: [], disconnections: 0, frequency: { value: 0 },
      gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} },
      connect(next) { this.connections.push(next); return next; },
      disconnect() { this.disconnections++; } };
    nodes.push(instance);
    return instance;
  };
  const destination = node(), source = node();
  let starts = 0, stops = 0;
  source.start = () => starts++;
  source.stop = () => stops++;
  const context = { sampleRate: 1000, currentTime: 2,
    createBuffer(channels, length) {
      assert.equal(channels, 1);
      assert.equal(length, 6000);
      const samples = new Float32Array(length);
      return { length, getChannelData: () => samples };
    },
    createBufferSource: () => source, createBiquadFilter: node, createGain: node };
  const stop = startWaterAmbience(context, destination);
  assert.equal(source.loop, true);
  assert.equal(starts, 1);
  assert.ok(source.buffer.getChannelData(0).some(x => x !== 0));
  assert.equal(nodes[2].type, "highpass");
  assert.equal(nodes[3].type, "lowpass");
  assert.equal(nodes[4].connections[0], destination);
  stop();
  stop();
  assert.equal(stops, 1);
  assert.ok(nodes.slice(1).every(n => n.disconnections >= 1));
});
