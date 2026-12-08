import {
  makeLinearChirp,
  buildRangeProfile,
  createSketchState,
  resetSketch,
  addHitsToSketch,
  summarizeSketch,
  db,
  rms,
} from './sonar-core.mjs';

const scanBtn = document.getElementById('scan-toggle');
const savePngBtn = document.getElementById('save-png');
const exportJsonBtn = document.getElementById('export-json');
const statusTitle = document.getElementById('status-title');
const statusSub = document.getElementById('status-sub');
const metricBand = document.getElementById('metric-band');
const metricFrames = document.getElementById('metric-frames');
const metricEcho = document.getElementById('metric-echo');
const metricMode = document.getElementById('metric-mode');
const diag = document.getElementById('diag');
const canvas = document.getElementById('sketch');
const ctx = canvas.getContext('2d');

const state = {
  scanning: false,
  calibrating: false,
  audioContext: null,
  sourceNode: null,
  captureNode: null,
  outputGain: null,
  mediaStream: null,
  captureBuffer: new Float32Array(0),
  captureLimit: 48000 * 4,
  sampleRate: 48000,
  selectedBand: null,
  chirp: null,
  scanTimer: null,
  headingRad: 0,
  headingAvailable: false,
  orientationPermissionAsked: false,
  scanHistory: [],
  sketch: createSketchState({ size: 256, maxRangeM: 1.8 }),
};

const CANDIDATE_BANDS = [
  { label: '19–20 kHz', f0: 19000, f1: 20000 },
  { label: '18–19 kHz', f0: 18000, f1: 19000 },
  { label: '18–20 kHz', f0: 18000, f1: 20000 },
];

function nowIso() {
  return new Date().toISOString();
}

function setStatus(title, subtitle) {
  statusTitle.textContent = title;
  statusSub.textContent = subtitle;
}

function drawBase() {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#041018';
  ctx.fillRect(0, 0, w, h);

  const originX = w / 2;
  const originY = h * 0.90;

  ctx.save();
  ctx.strokeStyle = 'rgba(100, 210, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 5; i += 1) {
    ctx.beginPath();
    ctx.arc(originX, originY, (w * 0.14) * i, Math.PI * 1.10, Math.PI * 1.90, false);
    ctx.stroke();
  }
  for (let i = -4; i <= 4; i += 1) {
    const angle = (i / 6) * (Math.PI / 2.2);
    const x = originX + Math.sin(angle) * w * 0.42;
    const y = originY - Math.cos(angle) * w * 0.42;
    ctx.beginPath();
    ctx.moveTo(originX, originY);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = '#39d0ff';
  ctx.beginPath();
  ctx.arc(originX, originY, 7, 0, Math.PI * 2);
  ctx.fill();
}

function drawSketch() {
  drawBase();
  const { size, grid } = state.sketch;
  const w = canvas.width;
  const h = canvas.height;
  let max = 0;
  for (let i = 0; i < grid.length; i += 1) max = Math.max(max, grid[i]);
  max = Math.max(1e-6, max);

  const cellW = w / size;
  const cellH = h / size;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = grid[y * size + x] / max;
      if (value < 0.08) continue;
      const alpha = Math.min(1, value * 0.85);
      const cx = (x + 0.5) * cellW;
      const cy = (y + 0.5) * cellH;
      const r = cellW * (value > 0.7 ? 1.2 : 0.9);
      ctx.fillStyle = `rgba(122,255,200,${0.12 + alpha * 0.55})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(122,255,200,${0.45 + alpha * 0.45})`;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.1, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function updateMetrics(summary = {}) {
  metricBand.textContent = state.selectedBand?.label || '—';
  metricFrames.textContent = String(summary.frames ?? state.sketch.frames ?? 0);
  metricEcho.textContent = summary.bestEchoM != null ? `${summary.bestEchoM.toFixed(2)} m` : '—';
  metricMode.textContent = state.headingAvailable ? 'Heading sketch' : 'Arc';
}

function updateDiag(extra = {}) {
  const payload = {
    ts: nowIso(),
    scanning: state.scanning,
    calibrating: state.calibrating,
    sampleRate: state.sampleRate,
    selectedBand: state.selectedBand,
    headingAvailable: state.headingAvailable,
    headingRad: state.headingAvailable ? Number(state.headingRad.toFixed(3)) : null,
    summary: summarizeSketch(state.sketch),
    historyTail: state.scanHistory.slice(-5),
    ...extra,
  };
  diag.textContent = JSON.stringify(payload, null, 2);
}

function appendCapture(chunk) {
  const merged = new Float32Array(Math.min(state.captureLimit, state.captureBuffer.length + chunk.length));
  const takeOld = Math.max(0, merged.length - chunk.length);
  if (takeOld > 0) {
    merged.set(state.captureBuffer.subarray(Math.max(0, state.captureBuffer.length - takeOld)));
  }
  merged.set(chunk.subarray(Math.max(0, chunk.length - (merged.length - takeOld))), takeOld);
  state.captureBuffer = merged;
}

async function requestOrientationPermissionIfNeeded() {
  if (state.orientationPermissionAsked) return;
  state.orientationPermissionAsked = true;
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try {
      await DeviceOrientationEvent.requestPermission();
    } catch {
      // ignore
    }
  }
}

window.addEventListener('deviceorientation', (ev) => {
  if (typeof ev.alpha === 'number') {
    state.headingAvailable = true;
    state.headingRad = (ev.alpha * Math.PI) / 180;
    metricMode.textContent = 'Heading sketch';
  }
});

async function ensureAudio() {
  if (state.audioContext) return;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      autoGainControl: false,
      echoCancellation: false,
      noiseSuppression: false,
    },
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioContext = new AudioCtx({ latencyHint: 'interactive' });
  await audioContext.audioWorklet.addModule('./sonar-capture-processor.js');

  const sourceNode = audioContext.createMediaStreamSource(stream);
  const captureNode = new AudioWorkletNode(audioContext, 'sonar-capture');
  const outputGain = audioContext.createGain();
  outputGain.gain.value = 1;
  outputGain.connect(audioContext.destination);

  captureNode.port.onmessage = (event) => {
    appendCapture(event.data);
  };

  sourceNode.connect(captureNode);
  captureNode.connect(audioContext.destination);
  captureNode.disconnect();

  state.mediaStream = stream;
  state.audioContext = audioContext;
  state.sourceNode = sourceNode;
  state.captureNode = captureNode;
  state.outputGain = outputGain;
  state.sampleRate = audioContext.sampleRate || 48000;
  state.captureLimit = Math.max(1, Math.round(state.sampleRate * 4));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function playChirp(chirp) {
  const ctxx = state.audioContext;
  const buffer = ctxx.createBuffer(1, chirp.length, state.sampleRate);
  buffer.copyToChannel(chirp, 0);
  const src = ctxx.createBufferSource();
  const gain = ctxx.createGain();
  gain.gain.value = 1;
  src.buffer = buffer;
  src.connect(gain).connect(state.outputGain);
  src.start();
  return buffer.duration;
}

function takeRecentWindow(msBefore = 80, msAfter = 240) {
  const total = Math.round((state.sampleRate * (msBefore + msAfter)) / 1000);
  if (state.captureBuffer.length < total) return state.captureBuffer.slice();
  return state.captureBuffer.slice(state.captureBuffer.length - total);
}

async function evaluateBand(band, frames = 6) {
  const chirp = makeLinearChirp({
    sampleRate: state.sampleRate,
    f0: band.f0,
    f1: band.f1,
    durationMs: 60,
    gain: 0.005,
  });

  let successes = 0;
  let totalDirect = 0;
  let best = null;
  for (let i = 0; i < frames; i += 1) {
    await playChirp(chirp);
    await sleep(220);
    const window = takeRecentWindow(80, 260);
    const profile = buildRangeProfile(window, chirp, state.sampleRate, {
      minRangeM: 0.08,
      maxRangeM: 1.8,
      threshold: 0.03,
      topN: 4,
      step: 2,
    });
    if (profile.ok) {
      successes += 1;
      totalDirect += profile.directPathScore;
      best = best == null || profile.directPathScore > best.directPathScore ? profile : best;
    }
    await sleep(70);
  }

  return {
    band,
    chirp,
    stableFrames: successes,
    meanDirectPath: successes ? totalDirect / successes : 0,
    bestProfile: best,
  };
}

async function calibrate() {
  state.calibrating = true;
  setStatus('Calibrating', 'Trying the bands we already know are most likely to work on your hardware.');
  updateDiag();

  const results = [];
  for (const band of CANDIDATE_BANDS) {
    const res = await evaluateBand(band, 5);
    results.push(res);
  }
  results.sort((a, b) => (b.stableFrames - a.stableFrames) || (b.meanDirectPath - a.meanDirectPath));
  const winner = results[0];
  state.calibrating = false;

  if (!winner || winner.stableFrames < 2) {
    updateDiag({ calibration: results });
    throw new Error('Calibration failed. No stable direct path in the 18–20 kHz region.');
  }

  state.selectedBand = winner.band;
  state.chirp = winner.chirp;
  metricBand.textContent = winner.band.label;
  updateDiag({ calibration: results });
}

async function scanOnce() {
  await playChirp(state.chirp);
  await sleep(220);
  const window = takeRecentWindow(80, 260);
  const profile = buildRangeProfile(window, state.chirp, state.sampleRate, {
    minRangeM: 0.08,
    maxRangeM: 1.8,
    threshold: 0.03,
    topN: 5,
    step: 2,
  });

  if (!profile.ok) {
    state.scanHistory.push({ ok: false, reason: profile.reason, directPathScore: profile.directPathScore ?? null });
    updateDiag({ lastScan: profile.reason });
    return false;
  }

  addHitsToSketch(state.sketch, profile.hits, {
    headingRad: state.headingRad,
    orientationQuality: state.headingAvailable ? 1 : 0,
  });
  const summary = summarizeSketch(state.sketch);
  state.scanHistory.push({
    ok: true,
    directPathScore: Number(profile.directPathScore.toFixed(4)),
    baseline: Number(profile.baseline.toFixed(4)),
    hits: profile.hits.map((h) => ({ rangeM: Number(h.rangeM.toFixed(3)), score: Number(h.score.toFixed(4)) })),
    noiseDbfs: Number(db(rms(window)).toFixed(2)),
  });
  drawSketch();
  updateMetrics(summary);
  updateDiag({ lastScan: state.scanHistory[state.scanHistory.length - 1] });
  return true;
}

async function startScanning() {
  if (state.scanning) return;
  scanBtn.disabled = true;
  try {
    await requestOrientationPermissionIfNeeded();
    await ensureAudio();
    await state.audioContext.resume();
    resetSketch(state.sketch);
    drawSketch();
    state.scanHistory = [];
    state.scanning = true;
    scanBtn.dataset.scanning = 'true';
    scanBtn.setAttribute('aria-pressed', 'true');
    scanBtn.textContent = 'STOP';
    setStatus('Calibrating', 'Checking which sonar band is stable on this device.');
    await calibrate();
    setStatus('Scanning', 'Painting a dotted echo sketch. Move the device slowly if you want more spatial variety.');
    updateMetrics(summarizeSketch(state.sketch));
    const loop = async () => {
      if (!state.scanning) return;
      await scanOnce();
      if (!state.scanning) return;
      state.scanTimer = setTimeout(loop, 120);
    };
    await loop();
  } catch (error) {
    console.error(error);
    setStatus('Stopped', error?.message || 'Scan failed.');
    state.scanning = false;
    scanBtn.dataset.scanning = 'false';
    scanBtn.setAttribute('aria-pressed', 'false');
    scanBtn.textContent = 'SCAN';
    updateDiag({ error: String(error?.message || error) });
  } finally {
    scanBtn.disabled = false;
  }
}

function stopScanning() {
  state.scanning = false;
  state.calibrating = false;
  if (state.scanTimer) {
    clearTimeout(state.scanTimer);
    state.scanTimer = null;
  }
  if (state.audioContext && state.audioContext.state === 'running') {
    state.audioContext.suspend().catch(() => {});
  }
  scanBtn.dataset.scanning = 'false';
  scanBtn.setAttribute('aria-pressed', 'false');
  scanBtn.textContent = 'SCAN';
  setStatus('Stopped', 'Sketch frozen. Tap SCAN to begin a new one.');
  updateMetrics(summarizeSketch(state.sketch));
  updateDiag();
}

function savePng() {
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `whisper-echo-sketch-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
  a.click();
}

function exportJson() {
  const payload = {
    version: 'sonar-0.2',
    ts: nowIso(),
    selectedBand: state.selectedBand,
    sampleRate: state.sampleRate,
    headingAvailable: state.headingAvailable,
    history: state.scanHistory,
    summary: summarizeSketch(state.sketch),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `whisper-sonar-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

scanBtn.addEventListener('click', async () => {
  if (state.scanning || state.calibrating) stopScanning();
  else await startScanning();
});
savePngBtn.addEventListener('click', savePng);
exportJsonBtn.addEventListener('click', exportJson);

window.addEventListener('beforeunload', () => stopScanning());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state.scanning || state.calibrating)) stopScanning();
});

drawSketch();
updateMetrics();
updateDiag();
