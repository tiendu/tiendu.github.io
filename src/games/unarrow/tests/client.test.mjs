import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountUnarrow, validSave } from '../client/main.mjs';
import { SESSION, readSession } from '../client/session.mjs';
import { createGameState } from '../client/state.mjs';
import { buildPuzzle, solve, canEscape, occupancy, difficultyForSeed, seedFromNumber, normalizeSeed, TUTORIAL } from '../puzzle-v8.mjs';
const markup=readFileSync(new URL('../Game.astro',import.meta.url),'utf8');
const selectors=new Set([...markup.matchAll(/\bdata-([\w-]+)(?=[\s=>])/g)].map(m=>`[data-${m[1]}]`));
test('menu markup has no daily controls or archive',()=>{assert.doesNotMatch(markup,/data-daily|data-date(?:-form)?\b|type="date"|Daily archive/i);});
test('state machine rejects invalid transitions',()=>{const seen=[],s=createGameState(x=>seen.push(x));assert.throws(()=>s.go('playing'));for(const k of ['loading','ready','playing','paused','playing','result','menu'])s.go(k);assert.deepEqual(seen,['menu','loading','ready','playing','paused','playing','result','menu']);});
class Element {
  constructor(){this.dataset={};this.attrs={};this.children=[];this.style={};this.hidden=false;this.textContent='';this.listeners={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x)};}
  setAttribute(k,v){this.attrs[k]=String(v);if(k==='class')this.classes=new Set(String(v).split(' '));}
  removeAttribute(k){delete this.attrs[k];}
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  replaceChildren(){this.children=[];}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  addEventListener(k,fn){this.listeners[k]=fn;}
  querySelector(s){if(s==='.unarrow-arrow:not(.is-exiting)')return this.children.find(x=>x.classes.has('unarrow-arrow')&&!x.classes.has('is-exiting'));if(s.startsWith('.'))return this.children.find(x=>x.classes.has(s.slice(1)));return null;}
  focus(){globalThis.document.activeElement=this;}
  click(){if(!this.disabled){this.onclick?.();this.listeners.click?.();}}
}
function harness(t){
  const store=new Map(),frames=[],intervals=new Map(),events={},workers=[],original=new Map();let url='https://example.test/games/tangle/',clock=1000,id=0,reduced=false,$,root;
  const assign=(k,v)=>{if(!original.has(k))original.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true});};
  t.after(()=>{for(const [k,d] of original){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  assign('localStorage',{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});assign('location',{get href(){return url;}});assign('history',{replaceState:(_,__,v)=>{url=v;}});assign('matchMedia',()=>({get matches(){return reduced;}}));assign('performance',{now:()=>clock});assign('requestAnimationFrame',fn=>frames.push(fn));assign('setInterval',fn=>{intervals.set(++id,fn);return id;});assign('clearInterval',i=>intervals.delete(i));assign('navigator',{});assign('Worker',undefined);assign('addEventListener',(k,fn)=>{events[k]=fn;});
  function mount(link=url){url=link;frames.length=0;intervals.clear();const nodes=new Map();root=new Element();root.querySelector=s=>{if(!selectors.has(s))return null;if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);};$=k=>root.querySelector(`[data-${k}]`);assign('document',{querySelector:()=>root,createElementNS:()=>new Element(),activeElement:null,hidden:false,addEventListener:(k,fn)=>{events[k]=fn;}});mountUnarrow();}
  function step(ms=50){clock+=ms;for(const f of [...intervals.values()])f();for(const f of frames.splice(0))f(clock);}
  function flush(){let n=0;while(frames.length){assert.ok(n++<1000);step();}}
  function arrow(id){const g=$('board').children.find(n=>n.attrs['aria-label']?.startsWith(`Arrow ${id+1},`));assert.ok(g,`missing arrow ${id}`);return g;}
  function open(seed){$('seed-input').value=seed;$('seed-form').onsubmit({preventDefault(){}});}
  function enableWorkers(){assign('setTimeout',()=>0);assign('clearTimeout',()=>{});assign('Worker',class {constructor(){workers.push(this);}postMessage(seed){this.seed=seed;}terminate(){this.closed=true;}});}
  return {store,frames,workers,mount,step,flush,arrow,open,enableWorkers,click:k=>$(k).click(),node:k=>$(k),state:()=>root.dataset.state,round:()=>JSON.parse(store.get(SESSION)).round,stats:()=>JSON.parse(store.get(SESSION)).stats,seed:()=>normalizeSeed($('seed').textContent),url:()=>url,activeWorker:()=>workers.findLast(w=>!w.closed),hide:()=>{document.hidden=true;events.visibilitychange();},show:()=>{document.hidden=false;events.visibilitychange();},pagehide:()=>events.pagehide(),reduced:v=>{reduced=v;}};
}
test('first visit menu, tutorial isolated, explicit resume, paused time and reload',t=>{
  const h=harness(t);h.mount();assert.equal(h.state(),'menu');assert.equal(h.node('how').open,true);assert.equal(h.node('resume').hidden,true);assert.equal(h.workers.length,0);
  h.click('level-easy');assert.equal(h.state(),'ready');const p=buildPuzzle(h.seed()),order=solve(p.arrows,p.size);assert.equal(p.difficulty,'easy');assert.equal(h.round(),null);h.arrow(order[0]).click();assert.equal(h.node('left').textContent,'12');
  h.step(5000);h.click('start');h.step(1000);h.arrow(order[0]).click();h.click('pause');assert.equal(h.state(),'paused');assert.equal(h.round().elapsedMs,1000);h.step(30000);assert.equal(h.round().elapsedMs,1000);assert.equal(h.node('time').textContent,'00:01.00');
  h.click('continue');h.step(2000);h.click('menu-back');assert.equal(h.state(),'menu');const saved=h.round();assert.equal(saved.elapsedMs,3000);assert.equal(saved.left.length,11);
  h.click('tutorial');assert.equal(h.state(),'playing');assert.equal(h.node('time').textContent,'—');h.arrow(0).click();assert.equal(h.node('errors').textContent,'1');const blocked=h.arrow(0);h.step(100);assert.ok(blocked.querySelector('.unarrow-speed').attrs.d);h.arrow(1).click();assert.equal(blocked.querySelector('.unarrow-speed').attrs.d,'');for(const id of [4,3,5,2,0])h.arrow(id).click();h.flush();assert.equal(h.state(),'result');assert.equal(h.node('result-heading').textContent,'You got it!');assert.deepEqual(h.round(),saved);assert.equal(h.stats().easy.clears,0);h.click('next');assert.equal(h.state(),'menu');assert.equal(h.node('how').open,false);
  h.click('level-medium');assert.equal(h.state(),'ready');assert.equal(h.node('replace-note').hidden,false);h.click('menu-back');assert.deepEqual(h.round(),saved);
  h.step(60000);h.mount();assert.equal(h.state(),'menu');assert.equal(h.node('resume').hidden,false);h.click('resume');assert.equal(h.state(),'playing');assert.equal(h.node('time').textContent,'00:03.00');assert.equal(h.node('left').textContent,'11');h.step(500);h.hide();assert.equal(h.state(),'paused');assert.equal(h.round().elapsedMs,3500);h.step(100000);h.show();assert.equal(h.state(),'paused');h.click('continue');h.step(500);h.pagehide();assert.equal(h.round().elapsedMs,4000);h.mount();assert.equal(h.state(),'menu');h.click('resume');assert.equal(h.node('time').textContent,'00:04.00');
  // Last legal shot commits stats immediately, even if animation is interrupted.
  for(const id of order.slice(1))h.arrow(id).click();assert.equal(h.round(),null);assert.equal(h.stats().easy.clears,1);h.click('menu-back');h.flush();assert.equal(h.state(),'menu');assert.equal(h.stats().easy.clears,1);h.mount();assert.equal(h.node('resume').hidden,true);assert.equal(h.stats().easy.clears,1);
});
test('all four levels: fair start, animation, stats, same-level Next and Replay',t=>{
  const h=harness(t);h.mount();for(const [d,n,count] of [['easy',8,12],['medium',10,18],['hard',14,28],['evil',18,42]]){
    h.open(seedFromNumber(d,0));assert.equal(h.state(),'ready');assert.equal(h.node('progress').max,count);assert.equal(h.node('board').attrs.viewBox,`-.48 -.48 ${n-.04} ${n-.04}`);const p=buildPuzzle(h.seed()),order=solve(p.arrows,n);h.click('start');
    const bad=p.arrows.find(a=>!canEscape(a,occupancy(p.arrows,n),n));assert.ok(bad);const g=h.arrow(bad.id),hit=g.querySelector('.hit').attrs.d;g.click();h.step(100);assert.equal(g.querySelector('.hit').attrs.d,hit);assert.ok(h.node('board').children.find(x=>x.classes.has('unarrow-penalty')).attrs.transform);h.flush();assert.ok(!g.attrs.style);
    h.reduced(true);g.click();h.step();assert.equal(g.querySelector('.unarrow-speed').attrs.d,'');h.flush();h.reduced(false);h.click('restart');assert.equal(h.state(),'ready');h.click('start');assert.equal(h.node('errors').textContent,'0');
    for(const id of order)h.arrow(id).click();h.flush();assert.equal(h.state(),'result');assert.equal(h.node('progress').value,count);assert.equal(h.stats()[d].clears,1);assert.equal(h.stats()[d].perfect,1);assert.equal(h.node('result-heading').textContent,'Untangled!');h.click('replay');assert.equal(h.state(),'ready');assert.equal(h.seed(),p.seed);h.click('start');for(const id of order)h.arrow(id).click();h.flush();h.click('next');assert.equal(h.state(),'ready');assert.equal(difficultyForSeed(h.seed()),d);assert.notEqual(h.seed(),p.seed);h.click('menu-back');
  }for(const d of ['easy','medium','hard','evil'])assert.equal(h.stats()[d].clears,2);
});
test('incoming link opens Ready, consumes URL, preserves previous saved round until Start',t=>{
  const h=harness(t);h.mount();h.click('level-hard');h.click('start');const old=h.round();const seed=seedFromNumber('evil',0);h.mount(`https://example.test/games/unarrow/?seed=${seed}&keep=1`);assert.equal(h.state(),'ready');assert.equal(h.seed(),seed);assert.equal(h.round().seed,old.seed);assert.equal(new URL(h.url()).searchParams.get('seed'),null);assert.equal(new URL(h.url()).searchParams.get('keep'),'1');h.click('menu-back');h.mount();assert.equal(h.state(),'menu');h.click('resume');assert.equal(h.seed(),old.seed);h.click('menu-back');h.open(seed);h.click('start');assert.equal(h.round().seed,seed);
});
test('cancel pending generation and ignore stale worker replies, failed load retains save',t=>{
  const h=harness(t);h.mount();h.open(seedFromNumber('medium',0));h.click('start');h.click('menu-back');const saved=h.round();h.enableWorkers();const evil=seedFromNumber('evil',100);h.open(evil);assert.equal(h.state(),'loading');const stale=h.activeWorker();h.click('menu-back');assert.ok(stale.closed);assert.equal(h.state(),'menu');stale.onmessage({data:{seed:evil,puzzle:{...buildPuzzle(seedFromNumber('evil',0)),seed:evil}}});assert.equal(h.state(),'menu');assert.deepEqual(h.round(),saved);
  h.open(evil);h.activeWorker().onerror();assert.equal(h.state(),'menu');assert.match(h.node('menu-status').textContent,/Could not prepare/);assert.deepEqual(h.round(),saved);h.click('resume');assert.equal(h.state(),'playing');assert.equal(h.seed(),saved.seed);h.click('menu-back');assert.ok(h.workers.every(w=>w.closed));
});
test('legacy migration preserves stats and last-confirmed elapsed without charging away time',t=>{
  const h=harness(t),p=buildPuzzle('U4-D20261210'),order=solve(p.arrows,p.size);h.store.set('unarrow:v3:round',JSON.stringify({seed:p.seed,left:p.arrows.filter(a=>a.id!==order[0]).map(a=>a.id),errors:1,start:1000,finish:null,lastShot:4000}));h.store.set('unarrow:v3:stats',JSON.stringify({clears:3,total:12000,perfect:2,fastest:3000,recent:[3000,4000,5000]}));h.mount();assert.equal(h.state(),'menu');assert.equal(h.round().elapsedMs,3000);assert.equal(h.stats().legacy.clears,3);h.click('resume');assert.equal(h.node('time').textContent,'00:06.00');for(const id of order.slice(1))h.arrow(id).click();h.flush();assert.equal(h.stats().legacy.clears,4);h.mount();assert.equal(h.round(),null);assert.equal(h.stats().legacy.clears,4);
});
test('unreachable saved subset rejected; tutorial and completed old save do not become Resume',t=>{
  const h=harness(t),p=buildPuzzle(seedFromNumber('hard',0));const blocked=p.arrows.find(a=>!canEscape(a,occupancy(p.arrows,p.size),p.size));assert.equal(validSave({seed:p.seed,left:p.arrows.filter(a=>a!==blocked).map(a=>a.id),elapsedMs:0,errors:0},p),false);h.store.set('unarrow:v3:round',JSON.stringify({seed:TUTORIAL,left:[1],errors:0,start:1,finish:null,lastShot:2}));h.mount();assert.equal(h.round(),null);h.store.delete(SESSION);h.store.set('unarrow:v3:round',JSON.stringify({seed:p.seed,left:[],errors:0,start:1,finish:2,lastShot:2}));assert.equal(readSession().round,null);
});
test('v3 last-shot interrupted clear is migrated exactly once',t=>{
  const h=harness(t);h.store.set('unarrow:v3:round',JSON.stringify({seed:'U8-E-000000',left:[],errors:1,start:1000,finish:null,lastShot:4000}));h.mount();assert.equal(h.round(),null);assert.equal(h.stats().legacy.clears,1);assert.equal(h.stats().legacy.total,6000);h.mount();assert.equal(h.stats().legacy.clears,1);
});

test('no prefetch on menu, tutorial, or Ready; play starts one and pause cancels it',t=>{
  const h=harness(t);h.enableWorkers();h.mount();assert.equal(h.workers.length,0);h.click('tutorial');assert.equal(h.state(),'playing');assert.equal(h.workers.length,0);h.click('menu-back');h.click('level-easy');assert.equal(h.state(),'ready');assert.equal(h.workers.length,0);h.click('start');assert.equal(h.workers.length,1);const w=h.activeWorker();h.click('pause');assert.ok(w.closed);assert.equal(h.state(),'paused');h.click('continue');assert.ok(h.activeWorker());h.click('menu-back');assert.ok(h.workers.every(w=>w.closed));
});

test('unavailable worker preserves saved round and requested seed for retry',t=>{
  const h=harness(t);h.mount();h.open(seedFromNumber('medium',0));h.click('start');h.click('menu-back');const saved=h.round();h.open(seedFromNumber('evil',100));assert.equal(h.state(),'menu');assert.match(h.node('menu-status').textContent,/Web Workers/);assert.equal(h.node('open-panel').open,true);assert.equal(normalizeSeed(h.node('seed-input').value),seedFromNumber('evil',100));assert.deepEqual(h.round(),saved);h.click('resume');assert.equal(h.state(),'playing');assert.equal(h.seed(),saved.seed);
});
test('keyboard repeat does not fire a shot; copy and share pause a timed round',async t=>{
  const h=harness(t);h.mount();h.open(seedFromNumber('easy',0));h.click('start');const p=buildPuzzle(h.seed()),id=solve(p.arrows,p.size)[0];h.arrow(id).listeners.keydown({key:'Enter',repeat:true,preventDefault(){}});assert.equal(h.node('left').textContent,'12');
  h.arrow(id).listeners.keydown({key:'Enter',repeat:false,preventDefault(){}});assert.equal(h.node('left').textContent,'11');let copied,shared;navigator.clipboard={writeText:async v=>{copied=v;}};navigator.share=async v=>{shared=v;};
  h.step(1000);h.click('copy');await Promise.resolve();assert.equal(h.state(),'paused');assert.equal(normalizeSeed(copied),p.seed);const stopped=h.round().elapsedMs;h.step(5000);assert.equal(h.round().elapsedMs,stopped);h.click('continue');h.click('share');await Promise.resolve();assert.equal(h.state(),'paused');assert.equal(new URL(shared.url).searchParams.get('seed'),p.seed);assert.equal(new URL(shared.url).pathname,'/games/tangle/');assert.equal(shared.title,'Tangle');assert.match(shared.text,/^TANGLE #/);
});
test('invalid incoming link is retained in the open-seed form for correction',t=>{
  const h=harness(t);h.mount('https://example.test/games/unarrow/?seed=U8-X-BAD');assert.equal(h.state(),'menu');assert.equal(h.node('open-panel').open,true);assert.equal(h.node('seed-input').value,'U8-X-BAD');assert.match(h.node('menu-status').textContent,/Invalid/);
});

test('Tangle result branding and canonical share URL preserve the puzzle seed',async t=>{
  const h=harness(t);h.mount();h.open(seedFromNumber('easy',0));const p=buildPuzzle(h.seed());h.click('start');for(const id of solve(p.arrows,p.size))h.arrow(id).click();h.flush();assert.equal(h.node('result-heading').textContent,'Untangled!');assert.equal(h.node('next').textContent,'Next tangle →');let shared;navigator.share=async v=>{shared=v;};h.click('share-result');await Promise.resolve();assert.equal(shared.title,'Tangle');assert.match(shared.text,/^TANGLE #/);assert.equal(new URL(shared.url).pathname,'/games/tangle/');assert.equal(new URL(shared.url).searchParams.get('seed'),p.seed);
});
