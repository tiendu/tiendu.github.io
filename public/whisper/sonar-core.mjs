export const SOUND_SPEED_MPS = 343;

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function rms(values) {
  if (!values || !values.length) return 0;
  let acc = 0;
  for (let i = 0; i < values.length; i += 1) acc += values[i] * values[i];
  return Math.sqrt(acc / values.length);
}

export function db(x) {
  return 20 * Math.log10(Math.max(1e-9, x));
}

export function hann(i, n) {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1));
}

export function makeLinearChirp({ sampleRate, f0, f1, durationMs = 60, gain = 0.01 }) {
  const n = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
  const out = new Float32Array(n);
  const T = n / sampleRate;
  const k = (f1 - f0) / Math.max(T, 1e-6);
  for (let i = 0; i < n; i += 1) {
    const t = i / sampleRate;
    const phase = 2 * Math.PI * (f0 * t + 0.5 * k * t * t);
    out[i] = Math.sin(phase) * hann(i, n) * gain;
  }
  return out;
}

export function decimate(values, factor = 2) {
  if (factor <= 1) return values;
  const out = new Float32Array(Math.ceil(values.length / factor));
  let j = 0;
  for (let i = 0; i < values.length; i += factor) out[j++] = values[i];
  return out;
}

export function correlationProfile(signal, template, { step = 2 } = {}) {
  const sig = decimate(signal, step);
  const tpl = decimate(template, step);
  const n = sig.length;
  const m = tpl.length;
  if (n < m + 4) return { values: new Float32Array(0), step };

  let tplNorm = 0;
  for (let i = 0; i < m; i += 1) tplNorm += tpl[i] * tpl[i];
  tplNorm = Math.sqrt(Math.max(1e-12, tplNorm));

  const out = new Float32Array(n - m + 1);
  for (let lag = 0; lag <= n - m; lag += 1) {
    let dot = 0;
    let sigNorm = 0;
    for (let i = 0; i < m; i += 1) {
      const sv = sig[lag + i];
      dot += sv * tpl[i];
      sigNorm += sv * sv;
    }
    out[lag] = dot / Math.max(1e-9, Math.sqrt(sigNorm) * tplNorm);
  }
  return { values: out, step };
}

export function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = Array.from(arr).sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[idx];
}

export function smooth1d(arr, radius = 2) {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i += 1) {
    let acc = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(arr.length - 1, i + radius); j += 1) {
      acc += arr[j];
      count += 1;
    }
    out[i] = acc / Math.max(1, count);
  }
  return out;
}

export function buildRangeProfile(signal, chirp, sampleRate, opts = {}) {
  const {
    minRangeM = 0.08,
    maxRangeM = 1.8,
    step = 2,
    threshold = 0.03,
    topN = 6,
  } = opts;

  const profile = correlationProfile(signal, chirp, { step });
  const corr = smooth1d(profile.values, 2);
  if (!corr.length) {
    return { ok: false, reason: 'too-short' };
  }

  let peak = -Infinity;
  let peakIdx = 0;
  for (let i = 0; i < corr.length; i += 1) {
    if (corr[i] > peak) {
      peak = corr[i];
      peakIdx = i;
    }
  }

  const baseline = percentile(corr, 0.75);
  if (!(peak > threshold)) {
    return {
      ok: false,
      reason: 'weak-direct-path',
      directPathScore: peak,
      baseline,
      corr,
      step,
    };
  }

  const minLag = peakIdx + Math.max(1, Math.round((2 * minRangeM * sampleRate) / (SOUND_SPEED_MPS * step)));
  const maxLag = Math.min(corr.length - 1, peakIdx + Math.max(4, Math.round((2 * maxRangeM * sampleRate) / (SOUND_SPEED_MPS * step))));

  const hits = [];
  for (let i = Math.max(1, minLag); i < maxLag - 1; i += 1) {
    const v = corr[i];
    if (v < baseline + 0.02) continue;
    if (v >= corr[i - 1] && v >= corr[i + 1]) {
      const lagSamples = (i - peakIdx) * step;
      const rangeM = (lagSamples / sampleRate) * (SOUND_SPEED_MPS / 2);
      hits.push({
        index: i,
        lagSamples,
        rangeM,
        score: v,
        strength: Math.max(0, (v - baseline) / Math.max(1e-6, peak - baseline)),
      });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  const selected = hits.slice(0, topN).sort((a, b) => a.rangeM - b.rangeM);

  return {
    ok: true,
    corr,
    step,
    baseline,
    directPathScore: peak,
    directPathIndex: peakIdx,
    hits: selected,
  };
}

export function createSketchState({ size = 256, maxRangeM = 1.8 } = {}) {
  return {
    size,
    maxRangeM,
    grid: new Float32Array(size * size),
    frames: 0,
    bestEchoM: null,
    points: [],
  };
}

export function resetSketch(state) {
  state.grid.fill(0);
  state.frames = 0;
  state.bestEchoM = null;
  state.points = [];
  return state;
}

function addBlob(state, x, y, weight, radiusPx = 3) {
  const { size, grid } = state;
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let dy = -radiusPx; dy <= radiusPx; dy += 1) {
    const yy = cy + dy;
    if (yy < 0 || yy >= size) continue;
    for (let dx = -radiusPx; dx <= radiusPx; dx += 1) {
      const xx = cx + dx;
      if (xx < 0 || xx >= size) continue;
      const d2 = dx * dx + dy * dy;
      const g = Math.exp(-d2 / Math.max(1, radiusPx * radiusPx));
      grid[yy * size + xx] += weight * g;
    }
  }
}

export function addHitsToSketch(state, hits, {
  headingRad = 0,
  arcWidthRad = Math.PI / 5,
  orientationQuality = 0,
} = {}) {
  const originX = state.size / 2;
  const originY = state.size * 0.90;
  const usable = hits.filter((h) => h.rangeM <= state.maxRangeM);
  if (!usable.length) return state;
  state.frames += 1;

  for (const hit of usable) {
    const normR = clamp(hit.rangeM / state.maxRangeM, 0, 1);
    const pxR = normR * state.size * 0.78;
    const spread = orientationQuality > 0.4 ? arcWidthRad * 0.35 : arcWidthRad;
    const samples = orientationQuality > 0.4 ? 3 : 7;
    for (let i = 0; i < samples; i += 1) {
      const t = samples === 1 ? 0 : (i / (samples - 1)) - 0.5;
      const angle = headingRad + t * spread;
      const x = originX + Math.sin(angle) * pxR;
      const y = originY - Math.cos(angle) * pxR;
      addBlob(state, x, y, 0.6 + hit.strength * 1.2, hit.strength > 0.7 ? 4 : 3);
      state.points.push({ x, y, score: hit.score, rangeM: hit.rangeM, strength: hit.strength });
    }
    if (state.bestEchoM == null || hit.score > usable[0].score) {
      state.bestEchoM = hit.rangeM;
    }
  }
  return state;
}

export function summarizeSketch(state) {
  let max = 0;
  for (let i = 0; i < state.grid.length; i += 1) max = Math.max(max, state.grid[i]);
  return { max, frames: state.frames, bestEchoM: state.bestEchoM };
}
