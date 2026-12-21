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
  // Soft, short bubble impulses with a descending frequency and no tune.
  for(const [fraction,amplitude] of [[.12,.075],[.37,.055],[.43,.04],[.72,.067],[.84,.045]]){
    const offset=Math.floor(length*fraction), duration=Math.min(Math.floor(sampleRate*.11),length-offset);
    for(let j=0;j<duration;j++){
      const t=j/sampleRate,env=Math.min(1,t*180)*Math.exp(-t*46)*(1-j/duration);
      buffer[offset+j]+=Math.sin(2*Math.PI*(210*t-380*t*t))*env*amplitude;
    }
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

let ambienceProfile={water:90,oxygen:80,activity:0,light:1,pan:0};
let activeAmbience=null;
const audioUnit=(n,fallback)=>Number.isFinite(n)?Math.min(1,Math.max(0,n)):fallback;
export function updateWaterAmbience(profile={}) {
  ambienceProfile={water:audioUnit(profile.water/100,.9)*100,oxygen:audioUnit(profile.oxygen/100,.8)*100,
    activity:audioUnit(profile.activity,0),light:audioUnit(profile.light,1),pan:Number.isFinite(profile.pan)?Math.max(-.65,Math.min(.65,profile.pan)):0};
  activeAmbience?.(ambienceProfile);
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
  const panner=typeof context.createStereoPanner==="function"?context.createStereoPanner():null;
  source.connect(high).connect(low).connect(gain);
  if(panner)gain.connect(panner).connect(destination);else gain.connect(destination);
  const smoothParam=(param,value)=>typeof param.setTargetAtTime==="function"?param.setTargetAtTime(value,context.currentTime,.45):param.value=value;
  const apply=({water,oxygen,activity,light,pan})=>{
    smoothParam(low.frequency,650+water*8.0+oxygen*2+activity*350);
    smoothParam(high.frequency,110+light*35+activity*35);
    smoothParam(gain.gain,.135+light*.055+oxygen*.0003+activity*.045);
    if(panner)smoothParam(panner.pan,pan);
  };
  const at = context.currentTime;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(.135+ambienceProfile.light*.055+ambienceProfile.oxygen*.0003+ambienceProfile.activity*.045, at + .65);
  const disconnect = () => {
    if(activeAmbience===apply)activeAmbience=null;
    for (const node of [source, high, low, gain,panner]) node?.disconnect();
  };
  source.onended = disconnect;
  try { source.start(at); } catch (error) { disconnect(); throw error; }
  activeAmbience=apply;
  // Set timbre immediately while the initial gain ramps in.
  low.frequency.value=650+ambienceProfile.water*8+ambienceProfile.oxygen*2;
  if(panner)panner.pan.value=ambienceProfile.pan;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    // Stop immediately on mute/backgrounding, no scheduled restart.
    try { source.stop(); } catch { /* Already ended. */ }
    disconnect();
  };
}
