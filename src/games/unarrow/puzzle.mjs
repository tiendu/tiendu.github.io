// U2 is a frozen generator version. Never change its output for existing seeds.
export const SIZE = 12;
export const PENALTY = 3000;
export const TUTORIALS = 5;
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
export function normalizeSeed(raw) {
  const s = String(raw ?? '').trim().toUpperCase();
  return /^U2-(?:[0-9A-F]{8}|D\d{8}|T[1-5])$/.test(s) ? s : null;
}
export function newSeed() {
  return `U2-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').toUpperCase()}`;
}
export function dailySeed(date = new Date()) {
  return `U2-D${date.toISOString().slice(0, 10).replaceAll('-', '')}`;
}
export const tutorialSeed = level => `U2-T${level}`;
export function tutorialLevel(seed) { return /^U2-T[1-5]$/.test(seed) ? Number(seed.at(-1)) : 0; }
export function turns(cells) {
  let t = 0;
  for (let i = 2; i < cells.length; i++) {
    if (cells[i][0] - cells[i-1][0] !== cells[i-1][0] - cells[i-2][0] ||
        cells[i][1] - cells[i-1][1] !== cells[i-1][1] - cells[i-2][1]) t++;
  }
  return t;
}
function ray(head, d, n) {
  const result = [];
  let [x, y] = head;
  while (inside(x += d[0], y += d[1], n)) result.push(index(x, y, n));
  return result;
}
export function occupancy(arrows, n) {
  const occ = new Int16Array(n*n).fill(-1);
  for (const a of arrows) for (const [x,y] of a.cells) occ[index(x,y,n)] = a.id;
  return occ;
}
export function blockers(a, occ, n) {
  return [...new Set(ray(a.cells.at(-1), a.direction, n).map(i => occ[i]).filter(id => id >= 0))];
}
export function canEscape(a, occ, n) { return blockers(a, occ, n).length === 0; }
export function solve(arrows, n) {
  const remaining = arrows.slice();
  const order = [];
  while (remaining.length) {
    const occ = occupancy(remaining, n);
    const i = remaining.findIndex(a => canEscape(a, occ, n));
    if (i < 0) return null;
    order.push(remaining.splice(i, 1)[0].id);
  }
  return order;
}
export function metrics(arrows, n) {
  const occ = occupancy(arrows, n);
  const deps = arrows.map(a => blockers(a, occ, n));
  const memo = new Map();
  // Dependencies in generated boards always point to later placements.
  function depth(id) {
    if (!memo.has(id)) memo.set(id, 1 + Math.max(0, ...deps[id].map(depth)));
    return memo.get(id);
  }
  return {
    count: arrows.length,
    coverage: arrows.reduce((s,a) => s+a.cells.length,0)/(n*n),
    free: deps.filter(d=>!d.length).length,
    avgTurns: arrows.reduce((s,a)=>s+turns(a.cells),0)/arrows.length,
    depth: Math.max(...arrows.map(a=>depth(a.id))),
  };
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
      const score=2.5-Math.abs(path.length-4.5)*0.9+turns(path)*0.35+tight/path.length*0.6+blocked*2.3+Math.min(exit.length,5)*0.38+rng()*2.5;
      if(score>bestScore) {bestScore=score;best={cells:path.reverse(),direction:d};}
    }
    const a={...best,id:arrows.length}; arrows.push(a);
    for(const [x,y] of a.cells) occ[index(x,y,n)]=a.id;
  }
  return arrows;
}
export function accepted(m) {
  return m.count>=25&&m.count<=32&&m.coverage>=0.84&&m.coverage<=0.98&&m.avgTurns>=1.1&&m.avgTurns<=2.4&&m.free/m.count>=0.14&&m.free/m.count<=0.38&&m.depth>=4&&m.depth<=10;
}
export function buildPuzzle(seed) {
  if (!normalizeSeed(seed) || normalizeSeed(seed)!==seed) throw new Error('Invalid puzzle seed');
  const level=tutorialLevel(seed);
  const n=level?[4,6,8,10,12][level-1]:SIZE;
  const rng=random(hash(seed));
  let best=null,bestScore=-Infinity;
  for(let attempt=0;attempt<(level?12:48);attempt++) {
    const arrows=candidate(n,rng,level<=2&&level?4:7,level===1?1:4);
    const m=metrics(arrows,n);
    const score=10-14*Math.abs(m.coverage-.92)-Math.abs(m.count-n*n/5)*.3-2*Math.abs(m.avgTurns-1.8)-5*Math.abs(m.free/m.count-.22)-.25*Math.abs(m.depth-6);
    if(score>bestScore) {bestScore=score;best={seed,size:n,arrows,metrics:m};}
    if(!level&&accepted(m)) return {seed,size:n,arrows,metrics:m};
  }
  return best;
}
