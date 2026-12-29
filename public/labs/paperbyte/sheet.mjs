import { MAX_CHUNKS } from "./codec.mjs?v=2";

export const SCAN_TILE = 640;

// A compact square-ish sheet keeps the complete 32-code PNG under 4k
// on both dimensions. The original 4x8 layout remains readable.
export function sheetLayout(count, legacy = false) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHUNKS) throw new Error("Invalid QR count.");
  const cols = count === 1 ? 1 : count <= 8 ? 2 : count <= 24 || legacy ? 4 : 6;
  return {cols, rows:Math.ceil(count / cols)};
}

export function sheetCandidates(width, height) {
  const grids = new Map();
  for (let count = 1; count <= MAX_CHUNKS; count++) {
    for (const legacy of [false,true]) {
      const g = sheetLayout(count,legacy);
      grids.set(g.cols + ":" + g.rows,g);
    }
  }
  // Exact-size sheets first (including legacy exports); allow proportionally
  // resized sheets too. Try denser layouts first on ambiguous aspect ratios.
  return [...grids.values()]
    .filter(g => Math.abs((width / height) / (g.cols / g.rows) - 1) < .012)
    .sort((a,b) => {
      const exact = g => width === g.cols * SCAN_TILE && height === g.rows * SCAN_TILE;
      return Number(exact(b)) - Number(exact(a)) || b.cols * b.rows - a.cols * a.rows;
    });
}

export function matchesSheet(count, cols, rows) {
  return [false,true].some(legacy => {
    const g = sheetLayout(count,legacy);
    return g.cols === cols && g.rows === rows;
  });
}
