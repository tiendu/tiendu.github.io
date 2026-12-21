// Three discrete, independently heritable cosmetic traits. A mutation is
// deliberately uncommon. Size also adjusts swimming speed and biomass.
export const TRAITS = Object.freeze({
  pattern: ["Solid", "Banded", "Speckled"],
  fins: ["Compact", "Rounded", "Flowing"],
  size: ["Small", "Medium", "Large"],
});

export function stableGenes(id) {
  // Legacy saves do not consume PRNG state when new fields are introduced.
  const hash = Math.imul(id >>> 0, 0x9e3779b1) >>> 0;
  return { pattern: hash % 3, fins: (hash >>> 9) % 3, size: (hash >>> 19) % 3 };
}

export function normalizeGenes(raw, id) {
  const defaults = stableGenes(id);
  const result = {};
  for (const key of Object.keys(TRAITS)) {
    const n = raw?.[key];
    result[key] = Number.isFinite(n) ? Math.max(0, Math.min(2, Math.floor(n))) : defaults[key];
  }
  return result;
}

export function inheritGenes(rng, parents = null) {
  const result = {};
  for (const key of Object.keys(TRAITS)) {
    if (!parents || rng() < 0.08) result[key] = Math.floor(rng() * 3);
    else {
      const parent = parents[Math.floor(rng() * 2)];
      result[key] = normalizeGenes(parent.genes, parent.id)[key];
    }
  }
  return result;
}

export function sizeFactor(fish) {
  return [0.85, 1, 1.15][normalizeGenes(fish.genes, fish.id).size];
}
