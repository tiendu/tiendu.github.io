import test from "node:test";
import assert from "node:assert/strict";
import { startWaterAmbience, waterSamples, updateWaterAmbience } from "../client/water-ambience.mjs";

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

test("water sound responds to ecology and stereo activity without recreating sources",()=>{
  const param=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},setTargetAtTime(v){this.value=v;}});
  const node=()=>({connect(n){return n;},disconnect(){},frequency:param(),gain:param(),pan:param()});
  const source=node(), high=node(),low=node(),gain=node(),pan=node();
  let starts=0,stops=0,filters=0;
  source.start=()=>starts++;source.stop=()=>stops++;
  const context={sampleRate:1000,currentTime:0,createBuffer(_,length){return {length,getChannelData:()=>new Float32Array(length)};},
    createBufferSource:()=>source,createBiquadFilter:()=>filters++===0?high:low,createGain:()=>gain,createStereoPanner:()=>pan};
  const stop=startWaterAmbience(context,node());
  updateWaterAmbience({water:20,oxygen:25,activity:0,light:.1,pan:-.4});
  const muted=low.frequency.value, quiet=gain.gain.value;
  assert.equal(pan.pan.value,-.4);
  updateWaterAmbience({water:92,oxygen:90,activity:.9,light:1,pan:.8});
  assert.ok(low.frequency.value>muted&&gain.gain.value>quiet);assert.equal(pan.pan.value,.65);
  assert.equal(starts,1);stop();const before=low.frequency.value;
  updateWaterAmbience({water:0,oxygen:0,activity:0,light:0,pan:0});
  assert.equal(low.frequency.value,before);assert.equal(stops,1);
});
