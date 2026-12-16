import {DECK,rank,suit,valid,shuffle,draw,apply,observation} from '../core/engine.mjs';
import {plans,exact} from '../core/solver.mjs';
import {sample,baseline} from './legacy.mjs';
import {completionCount,riskModel,PAIRS} from './features.mjs';
export {plans,exact,sample,baseline};
export const PROFILES={aggressor:{progress:1.25,safety:.45,flex:.7,denial:.35},defender:{progress:.95,safety:1.3,flex:1,denial:1.3},balanced:{progress:1.1,safety:.8,flex:.85,denial:.75}};
export function personality(random,style=Object.keys(PROFILES)[Math.floor(random()*3)]){if(!PROFILES[style])throw Error('profile');return {style,...Object.fromEntries(Object.entries(PROFILES[style]).map(([k,v])=>[k,v*(.9+.2*random())]))};}
function profile(o,p){const q=typeof p==='string'?{style:p,...PROFILES[p]}:p;const min=Math.min(...o.counts.filter((_,i)=>i!==o.me));const crowded=(o.counts.length-2)/4;const adaptive=q.style==='balanced';return {...q,progress:q.progress*(1+.25*crowded+(min<=2?.25:0))*(adaptive&&min>=4?1.15:1),safety:q.safety*(min<=2?(adaptive?2:1.6):1),denial:q.denial*(min<=2?(adaptive?2:1.5):1),flex:q.flex*(min<=2?.7:1)};}
const add=(m,c)=>{const a=m.cards;if(a.includes(c))return false;const r=rank(a[0]);if(a.every(x=>rank(x)===r))return a.length<4&&rank(c)===r;if(suit(c)!==suit(a[0]))return false;let lo=13,hi=1;for(const x of a){const v=rank(x);if(v<lo)lo=v;if(v>hi)hi=v;}return rank(c)===lo-1||rank(c)===hi+1;};
function extensions(t){const out=new Set();for(const m of t){const a=m.cards,r=rank(a[0]);if(a.every(x=>rank(x)===r)){if(a.length<4)for(let s=0;s<4;s++){const c=s*13+r-1;if(!a.includes(c))out.add(c);}}else{let lo=51,hi=0;for(const c of a){lo=Math.min(lo,c);hi=Math.max(hi,c);}if(rank(lo)>1)out.add(lo-1);if(rank(hi)<13)out.add(hi+1);}}return out;}
const complement=completionCount;
function available(o){const blocked=new Set([...o.hand,...o.pile,...o.melds.flatMap(m=>m.cards),...o.known.flat()]);return DECK.filter(c=>!blocked.has(c));}
function heuristic(o,p,q,worlds,unknown,cache){if(!p.left.length)return 100;const key=p.left.slice().sort((a,b)=>a-b).join(',');let v=cache.get(key);if(!v){v=[exact(p.left),complement(p.left,unknown)];cache.set(key,v);}let danger=0,opened=0;const next=(o.me+1)%o.counts.length;const old=extensions(o.melds);const newly=new Set([...extensions(p.table)].filter(c=>!old.has(c)));for(const w of worlds){const h=w.hands[next];if(p.discard!==null&&(p.table.some(m=>add(m,p.discard))||PAIRS[p.discard].some(([a,b])=>h.includes(a)&&h.includes(b))))danger+=o.counts[next]<=2?2:1;for(let i=0;i<w.hands.length;i++)if(i!==o.me)opened+=w.hands[i].filter(c=>newly.has(c)).length*(o.counts[i]<=2?2:1);}
return -q.progress*p.left.length+q.flex*(.55*v[0]+.14*v[1])-q.safety*danger/Math.max(1,worlds.length)-q.denial*opened/Math.max(1,worlds.length*(o.counts.length-1));}
// Fast policy used in simulated future turns, deliberately sees only its observation.
export function fastPlay(o,p='balanced'){
 const q=profile(o,p),u=available(o),cache=new Map(),next=(o.me+1)%o.counts.length,risk=riskModel(o),old=extensions(o.melds);let best=null,score=-Infinity;
 for(const a of plans(o.hand,o.melds,o.taken)){
  if(!a.left.length)return a;const key=a.left.slice().sort((x,y)=>x-y).join(',');let val=cache.get(key);if(!val){val=[exact(a.left),complement(a.left,u)];cache.set(key,val);}
  const d=a.discard===null?0:(a.table.some(m=>add(m,a.discard))?1:risk[a.discard]);
  const newly=[...extensions(a.table)].filter(c=>!old.has(c));let open=0;
  for(let i=0;i<o.counts.length;i++)if(i!==o.me)for(const c of newly){if(o.known[i].includes(c))open+=1;else if(u.includes(c))open+=Math.max(0,o.counts[i]-o.known[i].length)/Math.max(1,u.length)*(o.counts[i]<=2?2:1);}
  const s=-q.progress*a.left.length+q.flex*(.5*val[0]+.17*val[1])-q.safety*d*(o.counts[next]<=2?2:1)-q.denial*open;
  if(s>score){best=a;score=s;}
 }return best;
}
export function fastDraw(o,profile='balanced'){const c=o.pile.at(-1);if(c===undefined)return 'stock';if(!o.stock&&o.pile.length<2)return 'pile';const p=fastPlay({...o,hand:[...o.hand,c],pile:o.pile.slice(0,-1),taken:c},profile);return p.left.length<o.hand.length||exact([...o.hand,c])>exact(o.hand)?'pile':'stock';}
// Compare the visible discard with a bounded, deterministic sample of plausible
// stock cards. No actual stock order, opponent hand, or RNG state is observed.
export function evaluatedDraw(o,p='balanced'){
 const c=o.pile.at(-1);if(c===undefined)return 'stock';if(!o.stock&&o.pile.length<2)return 'pile';
 const q=profile(o,p),pool=o.stock?available(o):o.pile.slice(0,-1);
 function score(card,taken){
  const x={...o,hand:[...o.hand,card],taken,pile:taken!==null?o.pile.slice(0,-1):o.stock?o.pile:o.pile.slice(-1)};
  const plan=fastPlay(x,p);if(!plan)return -100;if(!plan.left.length)return 16;
  const unknown=available(x),risk=riskModel(x),next=(o.me+1)%o.counts.length;
  const d=plan.discard===null?0:plan.table.some(m=>add(m,plan.discard))?1:risk[plan.discard];
  return -q.progress*plan.left.length+q.flex*(.5*exact(plan.left)+.22*completionCount(plan.left,unknown))-q.safety*d*(o.counts[next]<=2?2:1);
 }
 const visible=score(c,c);if(visible===16)return 'pile';if(!pool.length)return fastDraw(o,p);
 // Shuffle a copy with an observation-derived seed; repeated views agree.
 let seed=o.hand.reduce((h,x)=>Math.imul(h^x,16777619),2166136261)^o.moves;
 const r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const candidates=shuffle(pool,r).slice(0,6),expected=candidates.reduce((n,d)=>n+score(d,null),0)/candidates.length;
 return visible>=expected+.12?'pile':'stock';
}
function restore(o,w){return {hands:w.hands.map((h,i)=>i===o.me?[...o.hand]:[...h]),stock:[...w.stock],pile:[...o.pile],melds:o.melds.map(m=>({owner:m.owner,cards:[...m.cards]})),known:o.known.map(h=>[...h]),turn:o.turn,phase:o.phase,taken:o.taken,moves:o.moves,recycles:0,forcedNoProgress:o.forcedNoProgress??0,stallReason:null,winner:null,stalled:false};}
function terminal(g,me){if(g.winner===me)return 1;if(g.winner!==null)return -1;if(g.stalled)return 0;return null;}
function rollout(o,w,a,seed,cycles){const g=restore(o,w),r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};apply(g,o.me,a,r);for(let i=0;i<cycles*o.counts.length;i++){const t=terminal(g,o.me);if(t!==null)return t;const p=g.turn;const d=fastDraw(observation(g,p));draw(g,p,d,r);apply(g,p,fastPlay(observation(g,p)),r);}const t=terminal(g,o.me);if(t!==null)return t;const me=g.hands[o.me].length,other=Math.min(...g.hands.filter((_,i)=>i!==o.me).map(h=>h.length));return Math.max(-.8,Math.min(.8,(other-me)/8));}
function ranked(o,q,worlds){const u=available(o),cache=new Map();return plans(o.hand,o.melds,o.taken).map(a=>({a,s:heuristic(o,a,q,worlds,u,cache)})).sort((a,b)=>b.s-a.s);}
export function choose(o,p,random,{samples=4,drawSamples=3,beam=3,cycles=1,rolloutWeight=6}={}){const q=profile(o,p),worlds=sample(o,random,Math.max(samples,drawSamples));if(o.phase==='draw'){const c=o.pile.at(-1);if(c===undefined)return 'stock';if(!o.stock&&o.pile.length<2)return 'pile';const pileO={...o,hand:[...o.hand,c],taken:c,pile:o.pile.slice(0,-1)};const pv=ranked(pileO,q,worlds)[0].s;if(pv>=100)return 'pile';let total=0;for(let i=0;i<drawSamples;i++){const w=worlds[i];const d=o.stock?w.stock.at(-1):o.pile[Math.floor(random()*(o.pile.length-1))];const x={...o,hand:[...o.hand,d],taken:null,pile:o.stock?o.pile:o.pile.slice(-1)};total+=Math.min(12,ranked(x,q,[w])[0].s);}return pv>=total/drawSamples?'pile':'stock';}
const top=ranked(o,q,worlds);if(top[0].s>=100||!cycles||beam===1)return top[0].a;const seeds=worlds.slice(0,samples).map(()=>Math.floor(random()*4294967296));let best=top[0].a,score=-Infinity;for(const {a,s} of top.slice(0,beam)){let v=0;for(let i=0;i<seeds.length;i++)v+=rollout(o,worlds[i],a,seeds[i],cycles);const total=s+rolloutWeight*v/seeds.length;if(total>score){score=total;best=a;}}return best;}
// Recommended runtime policy based on held-out head-to-head results.
export function decide(o,personalityProfile){return o.phase==='draw'?(o.counts.length===4?evaluatedDraw:fastDraw)(o,personalityProfile):fastPlay(o,personalityProfile);}
