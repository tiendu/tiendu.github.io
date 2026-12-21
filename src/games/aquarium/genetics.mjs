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

// These small heritable metabolic and motion variations are separate from
// the original cosmetic genes, so legacy skin/fins never get re-rolled.
export const LIFESTYLE = Object.freeze({pace:["Gentle","Steady","Active"], metabolism:["Frugal","Balanced","Hungry"]});
const geneHash = n => {let h=Math.imul(n|0,0x85ebca6b);h^=h>>>16;h=Math.imul(h,0xc2b2ae35);return (h^(h>>>13))>>>0;};
export function normalizeLifestyle(raw,id) {
  const h=geneHash(id);
  return {pace:Number.isInteger(raw?.pace)?Math.max(0,Math.min(2,raw.pace)):h%3,
    metabolism:Number.isInteger(raw?.metabolism)?Math.max(0,Math.min(2,raw.metabolism)):(h>>>11)%3};
}
export function inheritLifestyle(id,parents=null) {
  if(!parents?.length)return normalizeLifestyle(null,id);
  const h=geneHash(id+parents[0].id*37+parents[1].id*101), a=normalizeLifestyle(parents[0].lifestyle,parents[0].id), b=normalizeLifestyle(parents[1].lifestyle,parents[1].id);
  return {pace:h%23===0?(h>>>9)%3:(h&1?a.pace:b.pace),metabolism:(h>>>8)%23===0?(h>>>19)%3:(h&4?a.metabolism:b.metabolism)};
}
export function inheritedTemperament(id,parents,fallback) {
  if(!parents?.length)return fallback;
  const h=geneHash(id+parents[0].id*71+parents[1].id*43);
  const v=parents[h&1].temperament;
  return h%19===0||!Number.isInteger(v)||v<0||v>3?fallback:v;
}
export const paceFactor=fish=>[.87,1,1.13][normalizeLifestyle(fish.lifestyle,fish.id).pace];
export const metabolismFactor=fish=>[.94,1,1.06][normalizeLifestyle(fish.lifestyle,fish.id).metabolism];
