// Original, quiet water-like soundscape. No audio downloads or timers.
// A periodic envelope and a short overlap blend keep the loop seamless.
export function waterSamples(length, sampleRate) {
  const buffer = new Float32Array(length);
  const fade = Math.min(Math.floor(sampleRate * 0.075), Math.floor(length / 4));
  let seed = 6739121, smooth = 0;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    smooth = smooth * 0.91 + white * 0.09;
    const phase = i / length * Math.PI * 2;
    const ripple = 0.8 + 0.12 * Math.sin(phase * 3) + 0.08 * Math.sin(phase * 7);
    buffer[i] = (smooth * 0.8 + white * 0.2) * ripple;
  }
  // Bridge the wrap point without introducing a periodic click.
  const first = buffer[0];
  for (let i = 0; i < fade; i++) {
    const t = (i + 1) / fade;
    const blend = t * t * (3 - 2 * t);
    const index = length - fade + i;
    buffer[index] = buffer[index] * (1 - blend) + first * blend;
  }
  return buffer;
}

/** @param {AudioContext} context @param {AudioNode} destination */
export function startWaterAmbience(context, destination) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 6), context.sampleRate);
  buffer.getChannelData(0).set(waterSamples(buffer.length, context.sampleRate));
  const source = context.createBufferSource();
  const high = context.createBiquadFilter();
  const low = context.createBiquadFilter();
  const gain = context.createGain();
  high.type = "highpass"; high.frequency.value = 145;
  low.type = "lowpass"; low.frequency.value = 1150;
  gain.gain.value = 0;
  source.buffer = buffer;
  source.loop = true;
  source.connect(high).connect(low).connect(gain).connect(destination);
  const at = context.currentTime;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.23, at + 0.65);
  const disconnect = () => {
    for (const node of [source, high, low, gain]) node.disconnect();
  };
  source.onended = disconnect;
  try { source.start(at); } catch (error) { disconnect(); throw error; }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    // Stop immediately on mute/backgrounding, no scheduled restart.
    try { source.stop(); } catch { /* Already ended. */ }
    disconnect();
  };
}
