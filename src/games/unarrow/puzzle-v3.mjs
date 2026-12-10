import * as legacy from './puzzle.mjs';
import { turns, metrics } from './puzzle.mjs';
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const inside = (x, y, n) => x >= 0 && y >= 0 && x < n && y < n;
const index = (x, y, n) => y * n + x;
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ seed >>> 15, seed | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function ray(head, d, n) {
  const result = [];
  let [x, y] = head;
  while (inside(x += d[0], y += d[1], n)) result.push(index(x, y, n));
  return result;
}
function candidate(n, rng, maxLength, maxTurns) {
  const occ = new Int16Array(n*n).fill(-1);
  const arrows = [];
  while (true) {
    const heads = [];
    for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
      if (occ[index(x,y,n)] >= 0) continue;
      for (const d of DIR) {
        const px=x-d[0], py=y-d[1];
        if (!inside(px,py,n) || occ[index(px,py,n)] >= 0) continue;
        const exit = ray([x,y],d,n);
        if (exit.every(i=>occ[i] < 0)) heads.push({head:[x,y],d,exit});
      }
    }
    if (!heads.length) break;
    const openRays = arrows.map(a=>ray(a.cells.at(-1),a.direction,n)).filter(r=>r.length && r.every(i=>occ[i]<0));
    let best, bestScore = -Infinity;
    // Sample candidates instead of favoring long, highly convoluted paths.
    for (let k=0;k<Math.min(18,heads.length);k++) {
      const j=k+Math.floor(rng()*(heads.length-k));
      [heads[k],heads[j]]=[heads[j],heads[k]];
      const {head,d,exit}=heads[k];
      const path=[head,[head[0]-d[0],head[1]-d[1]]];
      const used=new Set([...exit,...path.map(p=>index(...p,n))]);
      const desired=2+Math.floor(rng()*(maxLength-1));
      while(path.length<desired) {
        const [x,y]=path.at(-1);
        const opts=DIR.map(([dx,dy])=>[x+dx,y+dy]).filter(([a,b])=>inside(a,b,n)&&occ[index(a,b,n)]<0&&!used.has(index(a,b,n))&&turns([...path,[a,b]])<=maxTurns);
        if(!opts.length) break;
        const p=opts[Math.floor(rng()*opts.length)]; path.push(p); used.add(index(...p,n));
      }
      // Prefer closing tight pockets, and an average of 4–5 cells per arrow.
      let tight=0;
      for(const [x,y] of path) for(const [dx,dy] of DIR) {
        const a=x+dx,b=y+dy;
        if(!inside(a,b,n)||occ[index(a,b,n)]>=0) tight++;
      }
      const cells=new Set(path.map(p=>index(...p,n)));
      const blocked=openRays.filter(r=>r.some(i=>cells.has(i))).length;
      const directionCount=arrows.filter(a=>a.direction[0]===d[0]&&a.direction[1]===d[1]).length;
      const score=2.5-Math.abs(path.length-4.5)*0.9+turns(path)*0.35+tight/path.length*0.6+blocked*2.3+Math.min(exit.length,5)*0.38-directionCount*.08+rng()*2.5;
      if(score>bestScore) {bestScore=score;best={cells:path.reverse(),direction:d};}
    }
    const a={...best,id:arrows.length}; arrows.push(a);
    for(const [x,y] of a.cells) occ[index(x,y,n)]=a.id;
  }
  return arrows;
}
// Six Crockford characters encode 30 bits; bare codes always mean U3.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PENALTY = legacy.PENALTY;
export const TUTORIAL = 'U3-T';
export { occupancy, canEscape, blockers, solve } from './puzzle.mjs';
export function normalizeSeed(raw) {
  let s = String(raw ?? '').trim();
  if (s.length > 2048) return null;
  if (/^https?:\/\//i.test(s)) {
    try { s = new URL(s).searchParams.get('seed') || ''; } catch { return null; }
  }
  s = s.trim().toUpperCase();
  if (legacy.normalizeSeed(s)) return s;
  if (s === TUTORIAL) return s;
  if (/^U3-D\d{8}$/.test(s)) {
    const d = s.slice(4), iso = `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6)}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(+date) && date.toISOString().slice(0,10) === iso ? s : null;
  }
  s = s.replace(/^U3-/, '').replace(/[- ]/g, '').replace(/O/g,'0').replace(/[IL]/g,'1');
  return s.length === 6 && [...s].every(c => ALPHABET.includes(c)) ? `U3-${s}` : null;
}
export function displaySeed(seed) {
  return /^U3-[0-9A-HJKMNP-TV-Z]{6}$/.test(seed) ? `${seed.slice(3,7)}-${seed.slice(7)}` : seed;
}
export function newSeed() {
  let v = crypto.getRandomValues(new Uint32Array(1))[0] & 0x3fffffff, s = '';
  for (let i=0;i<6;i++) { s=ALPHABET[v&31]+s; v >>>= 5; }
  return `U3-${s}`;
}
export function dailySeed(date = new Date()) { return `U3-D${date.toISOString().slice(0,10).replaceAll('-','')}`; }
export const isTutorial = seed => seed === TUTORIAL || Boolean(legacy.tutorialLevel(seed));
export function accepted(m) {
  return m.count>=25 && m.count<=32 && m.coverage>=.84 && m.coverage<=.98 && m.avgTurns>=1.1 && m.avgTurns<=2.4 && m.free/m.count>=.15 && m.free/m.count<=.38 && m.depth>=4 && m.depth<=10 && m.directionSpread<=8;
}
function quality(arrows,n) {
  const m=metrics(arrows,n), counts=DIR.map(d=>arrows.filter(a=>a.direction[0]===d[0]&&a.direction[1]===d[1]).length);
  const used=new Set(arrows.flatMap(a=>a.cells.map(p=>index(...p,n))));
  let holes=0;
  for(let y=0;y<n-1;y++)for(let x=0;x<n-1;x++)if([[x,y],[x+1,y],[x,y+1],[x+1,y+1]].every(p=>!used.has(index(...p,n))))holes++;
  return {...m,directionSpread:Math.max(...counts)-Math.min(...counts),holes};
}
export function buildPuzzle(raw) {
  const seed=normalizeSeed(raw);
  if(!seed)throw new Error('Invalid puzzle seed');
  if(seed.startsWith('U2-'))return legacy.buildPuzzle(seed);
  if(seed===TUTORIAL){
    const paths=[[[0,0],[1,0],[1,1]],[[2,1],[3,1],[3,0]],[[0,3],[0,2],[1,2],[1,3]],[[2,4],[3,4],[3,3]],[[2,2],[3,2],[4,2],[4,1]],[[0,4],[1,4]]];
    const arrows=paths.map((cells,id)=>({id,cells,direction:cells.at(-1).map((v,j)=>v-cells.at(-2)[j])}));
    return {seed,size:5,arrows,metrics:{count:arrows.length}};
  }
  const n=12,rng=random(hash(seed));let best=null,bestScore=-Infinity;
  for(let attempt=0;attempt<48;attempt++){
    const arrows=candidate(n,rng,7,4),m=quality(arrows,n);
    const score=10+(accepted(m)?1.5:0)-22*Math.abs(m.coverage-.92)-Math.abs(m.count-28)*.3-2*Math.abs(m.avgTurns-1.8)-8*Math.abs(m.free/m.count-.2)-.4*Math.abs(m.depth-6)-.25*m.directionSpread-1.4*m.holes;
    const p={seed,size:n,arrows,metrics:m};
    if(score>bestScore){best=p;bestScore=score;}
    if(accepted(m)&&!m.holes)return p;
  }
  return best;
}
