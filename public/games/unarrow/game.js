(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DIRS = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];

  const CONFIG = {
    size: 12,
    minArrows: 24,
    maxArrows: 32,
    minCoverage: 0.84,
    maxCoverage: 0.95,
    minFreeRatio: 0.15,
    maxFreeRatio: 0.30,
    minAvgTurns: 1.1,
    maxAvgTurns: 2.6,
    penaltySeconds: 3,
    maxVariants: 24,
  };

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const boardEl = document.getElementById('board');
  const overlayEl = document.getElementById('overlay');
  const seedTextEl = document.getElementById('seedText');
  const timeTextEl = document.getElementById('timeText');
  const mistakesTextEl = document.getElementById('mistakesText');
  const countTextEl = document.getElementById('countText');
  const finalTimeEl = document.getElementById('finalTime');
  const finalMetaEl = document.getElementById('finalMeta');
  const messageEl = document.getElementById('message');

  const restartBtn = document.getElementById('restartBtn');
  const newBtn = document.getElementById('newBtn');
  const dailyBtn = document.getElementById('dailyBtn');
  const copyBtn = document.getElementById('copyBtn');
  const nextBtn = document.getElementById('nextBtn');
  const playAgainBtn = document.getElementById('playAgainBtn');

  const state = {
    seed: '',
    template: [],
    active: [],
    metrics: null,
    mistakes: 0,
    cleared: 0,
    epoch: 0,
    busy: false,
    startedAt: 0,
    started: false,
    finished: false,
    timerId: null,
  };

  function key(x, y) {
    return `${x},${y}`;
  }

  function inside(x, y, n) {
    return x >= 0 && y >= 0 && x < n && y < n;
  }

  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function randomSeed() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    const source = crypto.getRandomValues(new Uint32Array(6));
    for (let i = 0; i < source.length; i += 1) {
      out += alphabet[source[i] % alphabet.length];
    }
    return out;
  }

  function dailySeed() {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    return `DAILY-${y}${m}${d}`;
  }

  function occupancy(arrows) {
    const occ = new Map();
    for (const arrow of arrows) {
      for (const [x, y] of arrow.cells) {
        occ.set(key(x, y), arrow.id);
      }
    }
    return occ;
  }

  function clearRay(head, direction, occ, size, ignoreId) {
    let [x, y] = head;
    const [dx, dy] = direction;
    while (inside((x += dx), (y += dy), size)) {
      const id = occ.get(key(x, y));
      if (id !== undefined && id !== ignoreId) {
        return false;
      }
    }
    return true;
  }

  function shuffled(items, rng) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function turnCount(cells) {
    let turns = 0;
    for (let i = 2; i < cells.length; i += 1) {
      const ax = cells[i - 1][0] - cells[i - 2][0];
      const ay = cells[i - 1][1] - cells[i - 2][1];
      const bx = cells[i][0] - cells[i - 1][0];
      const by = cells[i][1] - cells[i - 1][1];
      if (ax !== bx || ay !== by) {
        turns += 1;
      }
    }
    return turns;
  }

  function generateCandidate(size, seedInt) {
    const rng = mulberry32(seedInt);
    let best = null;
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 28; attempt += 1) {
      const occ = new Map();
      const arrows = [];

      while (occ.size < size * size) {
        const candidates = [];
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            if (occ.has(key(x, y))) continue;
            for (const dir of DIRS) {
              const prevX = x - dir[0];
              const prevY = y - dir[1];
              if (!inside(prevX, prevY, size) || occ.has(key(prevX, prevY))) continue;
              if (!clearRay([x, y], dir, occ, size)) continue;
              candidates.push({ head: [x, y], direction: dir });
            }
          }
        }

        if (!candidates.length) break;

        let choice = null;
        let choiceScore = -Infinity;
        for (const candidate of shuffled(candidates, rng).slice(0, 40)) {
          const { head, direction } = candidate;
          const desiredLength = 2 + Math.floor(rng() * Math.min(9, size));
          const path = [head, [head[0] - direction[0], head[1] - direction[1]]];
          const used = new Set(path.map(([x, y]) => key(x, y)));

          const onEscapeRay = (x, y) => {
            if (direction[0] !== 0) {
              return y === head[1] && (x - head[0]) * direction[0] > 0;
            }
            return x === head[0] && (y - head[1]) * direction[1] > 0;
          };

          while (path.length < desiredLength) {
            const [x, y] = path[path.length - 1];
            const options = DIRS
              .map(([dx, dy]) => [x + dx, y + dy])
              .filter(([nx, ny]) => inside(nx, ny, size))
              .filter(([nx, ny]) => !occ.has(key(nx, ny)))
              .filter(([nx, ny]) => !used.has(key(nx, ny)))
              .filter(([nx, ny]) => !onEscapeRay(nx, ny));

            if (!options.length) break;
            const next = options[Math.floor(rng() * options.length)];
            path.push(next);
            used.add(key(next[0], next[1]));
          }

          const turns = turnCount(path);
          const lengthScore = Math.min(path.length, 7) * 0.75;
          const turnScore = turns * 0.55;
          const jitter = rng() * 3;
          const totalScore = lengthScore + turnScore + jitter;
          if (totalScore > choiceScore) {
            choiceScore = totalScore;
            choice = {
              cells: path.slice().reverse(),
              direction,
            };
          }
        }

        if (!choice) break;

        const arrow = {
          id: arrows.length,
          cells: choice.cells,
          direction: choice.direction,
          turns: turnCount(choice.cells),
        };
        arrows.push(arrow);
        for (const [x, y] of arrow.cells) {
          occ.set(key(x, y), arrow.id);
        }
      }

      if (!arrows.length) continue;

      const free = arrows.filter((arrow) => clearRay(arrow.cells[arrow.cells.length - 1], arrow.direction, occ, size, arrow.id)).length;
      const score = occ.size * 1.8 + arrows.length * 1.2 - free * 2.5;
      if (score > bestScore) {
        bestScore = score;
        best = arrows;
      }
    }

    return best || [];
  }

  function evaluateBoard(arrows, size) {
    const occ = occupancy(arrows);
    const usedCells = occ.size;
    const freeCount = arrows.filter((arrow) => clearRay(arrow.cells[arrow.cells.length - 1], arrow.direction, occ, size, arrow.id)).length;
    const totalTurns = arrows.reduce((sum, arrow) => sum + arrow.turns, 0);
    const avgTurns = arrows.length ? totalTurns / arrows.length : 0;
    const coverage = usedCells / (size * size);
    const freeRatio = arrows.length ? freeCount / arrows.length : 0;

    let score = 0;
    score += Math.max(0, 1 - Math.abs(coverage - 0.90) / 0.10) * 4;
    score += Math.max(0, 1 - Math.abs(freeRatio - 0.22) / 0.15) * 3;
    score += Math.max(0, 1 - Math.abs(avgTurns - 1.8) / 1.4) * 3;
    score += Math.max(0, 1 - Math.abs(arrows.length - 28) / 8) * 3;

    return {
      usedCells,
      freeCount,
      totalTurns,
      avgTurns,
      coverage,
      freeRatio,
      arrowCount: arrows.length,
      score,
    };
  }

  function boardAccepted(metrics) {
    return metrics.arrowCount >= CONFIG.minArrows &&
      metrics.arrowCount <= CONFIG.maxArrows &&
      metrics.coverage >= CONFIG.minCoverage &&
      metrics.coverage <= CONFIG.maxCoverage &&
      metrics.freeRatio >= CONFIG.minFreeRatio &&
      metrics.freeRatio <= CONFIG.maxFreeRatio &&
      metrics.avgTurns >= CONFIG.minAvgTurns &&
      metrics.avgTurns <= CONFIG.maxAvgTurns;
  }

  function buildBoard(seedText) {
    const size = CONFIG.size;
    const base = hashString(`UNARROW|v1|${seedText}`);
    let fallback = null;

    for (let variant = 0; variant < CONFIG.maxVariants; variant += 1) {
      const seedInt = (base + Math.imul(variant + 1, 2654435761)) >>> 0;
      const arrows = generateCandidate(size, seedInt);
      const metrics = evaluateBoard(arrows, size);
      const candidate = { arrows, metrics };
      if (!fallback || metrics.score > fallback.metrics.score) {
        fallback = candidate;
      }
      if (boardAccepted(metrics)) {
        return candidate;
      }
    }

    return fallback;
  }

  function createSvg(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) {
      el.setAttribute(name, value);
    }
    return el;
  }

  function polylinePoints(points) {
    return points.map(([x, y]) => `${x},${y}`).join(' ');
  }

  function shapeArrow(group, points, direction) {
    const tipBase = points[points.length - 1];
    const [dx, dy] = direction;
    const tip = [tipBase[0] + dx * 0.31, tipBase[1] + dy * 0.31];
    const back = [tipBase[0] - dx * 0.14, tipBase[1] - dy * 0.14];
    group.querySelector('.shaft').setAttribute('points', polylinePoints(points));
    group.querySelector('.hit').setAttribute('points', polylinePoints(points.concat([tip])));
    group.querySelector('.head').setAttribute('points', polylinePoints([
      tip,
      [back[0] - dy * 0.25, back[1] + dx * 0.25],
      [back[0] + dy * 0.25, back[1] - dx * 0.25],
    ]));
  }

  function cloneBoard(arrows) {
    return arrows.map((arrow) => ({
      ...arrow,
      cells: arrow.cells.map(([x, y]) => [x, y]),
    }));
  }

  function escapePath(arrow) {
    const path = arrow.cells.map(([x, y]) => [x, y]);
    const head = arrow.cells[arrow.cells.length - 1];
    const [dx, dy] = arrow.direction;
    const extension = CONFIG.size + arrow.cells.length + 2;
    path.push([head[0] + dx * extension, head[1] + dy * extension]);
    return { path, extension, length: arrow.cells.length - 1 };
  }

  function pointAt(path, cumulative, distance) {
    for (let i = 1; i < cumulative.length; i += 1) {
      if (distance <= cumulative[i]) {
        const start = cumulative[i - 1];
        const end = cumulative[i];
        const t = end === start ? 0 : (distance - start) / (end - start);
        return [
          path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
          path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
        ];
      }
    }
    return path[path.length - 1];
  }

  function segmentAt(path, cumulative, length, offset) {
    const end = offset + length;
    const points = [pointAt(path, cumulative, offset)];
    for (let i = 1; i < cumulative.length - 1; i += 1) {
      if (cumulative[i] > offset && cumulative[i] < end) {
        points.push(path[i]);
      }
    }
    points.push(pointAt(path, cumulative, end));
    return points;
  }

  function canEscape(arrow) {
    return clearRay(
      arrow.cells[arrow.cells.length - 1],
      arrow.direction,
      occupancy(state.active),
      CONFIG.size,
      arrow.id,
    );
  }

  function flashArrow(group, className, duration = 420) {
    group.classList.remove('bad', 'hint');
    group.classList.add(className);
    window.setTimeout(() => group.classList.remove(className), duration);
  }

  function setMessage(text) {
    messageEl.textContent = text;
  }

  function formatTime(ms) {
    const centiseconds = Math.floor(ms / 10);
    const minutes = Math.floor(centiseconds / 6000);
    const seconds = Math.floor((centiseconds % 6000) / 100);
    const fractions = centiseconds % 100;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(fractions).padStart(2, '0')}`;
  }

  function elapsedMs() {
    if (!state.startedAt) return 0;
    return performance.now() - state.startedAt;
  }

  function totalMs() {
    return elapsedMs() + state.mistakes * CONFIG.penaltySeconds * 1000;
  }

  function updateStats() {
    timeTextEl.textContent = formatTime(totalMs());
    mistakesTextEl.textContent = String(state.mistakes);
    countTextEl.textContent = `${state.cleared} / ${state.template.length}`;
  }

  function stopTimer() {
    if (state.timerId) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function startTimer() {
    if (state.started) return;
    state.started = true;
    state.startedAt = performance.now();
    updateStats();
    state.timerId = window.setInterval(updateStats, 50);
  }

  function renderBoard() {
    boardEl.replaceChildren();
    boardEl.setAttribute('viewBox', `-0.85 -0.85 ${CONFIG.size + 1.7} ${CONFIG.size + 1.7}`);

    for (let y = 0; y < CONFIG.size; y += 1) {
      for (let x = 0; x < CONFIG.size; x += 1) {
        boardEl.appendChild(createSvg('circle', {
          cx: x,
          cy: y,
          r: 0.024,
          fill: 'var(--line)',
          'pointer-events': 'none',
        }));
      }
    }

    for (const arrow of state.active) {
      const group = createSvg('g', {
        class: 'arrow',
        'data-id': arrow.id,
        role: 'button',
        tabindex: '0',
        'aria-label': `Arrow ${arrow.id + 1}`,
      });
      group.append(
        createSvg('polyline', { class: 'hit' }),
        createSvg('polyline', { class: 'shaft' }),
        createSvg('polygon', { class: 'head' }),
      );
      shapeArrow(group, arrow.cells, arrow.direction);
      group.addEventListener('click', () => fireArrow(arrow));
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          fireArrow(arrow);
        }
      });
      boardEl.appendChild(group);
    }
  }

  function showOverlay() {
    finalTimeEl.textContent = formatTime(totalMs());
    finalMetaEl.textContent = `${state.mistakes} mistakes · +${state.mistakes * CONFIG.penaltySeconds}s penalty`;
    overlayEl.hidden = false;
  }

  function finishRound() {
    state.finished = true;
    state.busy = false;
    stopTimer();
    updateStats();
    showOverlay();
    setMessage('Board cleared. Beat the clock again, or move on.');
  }

  function fireArrow(arrow) {
    if (state.busy || state.finished) return;
    if (!state.active.includes(arrow)) return;

    startTimer();
    const group = boardEl.querySelector(`[data-id="${arrow.id}"]`);
    if (!canEscape(arrow)) {
      state.mistakes += 1;
      updateStats();
      flashArrow(group, 'bad');
      setMessage('Blocked. Remove the arrow in front of its tip first.');
      return;
    }

    state.busy = true;
    setMessage('');
    group.classList.remove('bad', 'hint');

    const { path, extension, length } = escapePath(arrow);
    const cumulative = path.map((_, index) => {
      if (index <= length) return index;
      return length + extension;
    });
    const travel = extension;
    const duration = prefersReducedMotion ? 0 : Math.min(700, 220 + length * 55);
    const startedAt = performance.now();
    const epoch = ++state.epoch;

    function tick(now) {
      if (epoch !== state.epoch) return;
      const progress = duration === 0 ? 1 : Math.min(1, (now - startedAt) / duration);
      const offset = progress * travel;
      const visiblePoints = segmentAt(path, cumulative, length, offset);
      shapeArrow(group, visiblePoints, arrow.direction);

      if (progress < 1) {
        requestAnimationFrame(tick);
        return;
      }

      state.active = state.active.filter((item) => item !== arrow);
      state.cleared = state.template.length - state.active.length;
      group.remove();
      state.busy = false;
      updateStats();

      if (state.active.length === 0) {
        finishRound();
      }
    }

    requestAnimationFrame(tick);
  }

  function resetRound() {
    state.epoch += 1;
    state.active = cloneBoard(state.template);
    state.mistakes = 0;
    state.cleared = 0;
    state.startedAt = 0;
    state.started = false;
    state.finished = false;
    state.busy = false;
    overlayEl.hidden = true;
    stopTimer();
    renderBoard();
    updateStats();
    setMessage('Tap a black arrow. If the path in front of its tip is clear, it leaves the board.');
  }

  function syncUrl(seed) {
    const url = new URL(window.location.href);
    url.searchParams.set('seed', seed);
    history.replaceState(null, '', url);
  }

  function loadSeed(seed, sync = true) {
    state.seed = seed;
    seedTextEl.textContent = seed;
    const built = buildBoard(seed);
    state.template = built.arrows;
    state.metrics = built.metrics;
    if (sync) syncUrl(seed);
    resetRound();
  }

  async function copySeed() {
    try {
      await navigator.clipboard.writeText(state.seed);
      setMessage(`Seed copied: ${state.seed}`);
    } catch {
      setMessage(`Copy failed. Seed: ${state.seed}`);
    }
  }

  function boot() {
    restartBtn.addEventListener('click', resetRound);
    newBtn.addEventListener('click', () => loadSeed(randomSeed()));
    dailyBtn.addEventListener('click', () => loadSeed(dailySeed()));
    copyBtn.addEventListener('click', copySeed);
    nextBtn.addEventListener('click', () => loadSeed(randomSeed()));
    playAgainBtn.addEventListener('click', resetRound);

    const url = new URL(window.location.href);
    const seed = url.searchParams.get('seed') || randomSeed();
    loadSeed(seed, Boolean(url.searchParams.get('seed')));
  }

  boot();
})();
