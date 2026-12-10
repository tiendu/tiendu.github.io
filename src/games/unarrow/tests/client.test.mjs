import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mountUnarrow } from '../client/main.mjs';
import { buildPuzzle, solve, canEscape, occupancy, difficultyForSeed, seedFromNumber } from '../puzzle-v8.mjs';

const markup=readFileSync(new URL('../Game.astro',import.meta.url),'utf8');
const selectors=new Set([...markup.matchAll(/\bdata-([\w-]+)(?=[\s=>])/g)].map(m=>`[data-${m[1]}]`));
test('markup has no daily controls or archive',()=>{
  assert.doesNotMatch(markup,/data-daily|data-date(?:-form)?\b|type="date"|Daily archive/i);
});

// Minimal DOM adapter to exercise the actual client controller without a browser.
// Layout, native sharing and SVG hit-testing still require real-device testing.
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
  click(){this.onclick?.();this.listeners.click?.();}
}
test('controller: tutorial, fair start, resume, concurrent exits, completed reload',()=>{
  const store=new Map(),frames=[];let url='https://example.test/games/unarrow/',clock=1000,interval=0,reduced=false;const original=new Map();
  const assign=(k,v)=>{if(!original.has(k))original.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true});};
  const setup=()=>{const nodes=new Map(),root=new Element();root.querySelector=s=>{if(!selectors.has(s))return null;if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);};assign('document',{querySelector:()=>root,createElementNS:()=>new Element(),activeElement:null});mountUnarrow();return k=>root.querySelector(`[data-${k}]`);};
  const step=(ms=50)=>{clock+=ms;const batch=frames.splice(0);for(const f of batch)f(clock);};
  const flush=()=>{let rounds=0;while(frames.length){assert.ok(rounds++<1000);step();}};
  const fire=($,id)=>{const g=$('board').children.find(n=>n.attrs['aria-label']?.startsWith(`Arrow ${id+1},`));assert.ok(g,`missing arrow ${id}`);g.click();};
  try{
    assign('localStorage',{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});assign('location',{get href(){return url;}});assign('history',{replaceState:(_,__,v)=>{url=v;}});assign('matchMedia',()=>({get matches(){return reduced;}}));assign('performance',{now:()=>clock});assign('requestAnimationFrame',fn=>{frames.push(fn);});assign('setInterval',()=>++interval);assign('clearInterval',()=>{});assign('navigator',{});
    let $=setup();assert.equal($('left').textContent,'6');assert.equal($('progress').max,6);assert.equal($('progress').value,0);assert.equal($('tutorial-mark').hidden,false);assert.equal($('loading-panel').hidden,true);fire($,0);assert.equal($('errors').textContent,'1');assert.equal($('progress').value,0);const blocked=$('board').children.find(n=>n.attrs['aria-label']?.startsWith('Arrow 1,'));step(100);assert.ok(blocked.querySelector('.unarrow-speed').attrs.d,'visible impact even on a short bump');fire($,1);assert.equal(blocked.querySelector('.unarrow-speed').attrs.d,'','successful shot cancels pending impact');const departing=$('board').children.find(n=>n.attrs['aria-label']?.startsWith('Arrow 2,'));step(50);assert.ok(departing.querySelector('.unarrow-speed').attrs.d,'visible launch feedback');for(const id of [4,3,5,2,0])fire($,id);flush();assert.equal($('result').hidden,false);assert.equal($('time').textContent,'—');assert.equal($('progress').value,6);assert.equal($('result-stats').hidden,true);assert.equal($('result-heading').textContent,'You got it!');
    $('next').click();assert.equal($('ready').hidden,false);assert.equal($('board').style.visibility,'hidden');assert.equal($('time').textContent,'00:00.00');assert.equal($('tutorial-mark').hidden,true);assert.equal($('progress').value,0);const p=buildPuzzle(new URL(url).searchParams.get('seed')),order=solve(p.arrows,p.size);
    fire($,order[0]);assert.equal($('left').textContent,String(p.arrows.length));$('start').click();
    const bad=p.arrows.find(a=>!canEscape(a,occupancy(p.arrows,p.size),p.size));assert.ok(bad);const badGroup=$('board').children.find(n=>n.attrs['aria-label']?.startsWith(`Arrow ${bad.id+1},`)),hitPath=badGroup.querySelector('.hit').attrs.d;
    fire($,bad.id);step(100);assert.equal(badGroup.querySelector('.hit').attrs.d,hitPath);const penalty=$('board').children.find(n=>n.classes.has('unarrow-penalty'));assert.ok(penalty.attrs.transform);assert.ok(badGroup.attrs.style.includes('--ink-pulse'));flush();assert.ok(!badGroup.attrs.style);assert.ok(!$('board').children.includes(penalty));
    reduced=true;fire($,bad.id);step(50);assert.equal(badGroup.querySelector('.unarrow-speed').attrs.d,'');assert.equal(badGroup.querySelector('.hit').attrs.d,hitPath);assert.ok(!badGroup.attrs.style);flush();reduced=false;
    $('restart').click();$('start').click();fire($,order[0]);assert.equal($('left').textContent,String(p.arrows.length-1));assert.equal($('progress').value,1);
    // Reload: accepted shots are committed, including in-flight animations.
    frames.length=0;$=setup();assert.equal($('left').textContent,String(p.arrows.length-1));assert.equal($('progress').value,1);assert.equal($('ready').hidden,true);
    for(const id of order.slice(1))fire($,id);flush();assert.equal($('result').hidden,false);assert.equal($('errors').textContent,'0');assert.equal($('result-heading').textContent,'Untangled!');assert.equal($('result-stats').hidden,false);assert.equal($('result-arrows').textContent,String(p.arrows.length));assert.equal($('result-errors').textContent,'0');assert.equal($('result-penalty').textContent,'+0s');assert.equal($('reaction').textContent,'Smooth operator.');assert.equal($('result').dataset.fresh,'true');assert.equal(JSON.parse(store.get('unarrow:v3:stats')).clears,1);
    $=setup();assert.equal($('result').hidden,false);assert.equal($('result').dataset.fresh,'false');assert.equal(JSON.parse(store.get('unarrow:v3:stats')).clears,1);
    $('replay').click();assert.equal($('ready').hidden,false);assert.equal($('left').textContent,String(p.arrows.length));
    // Existing date-coded share links and saves now behave like normal rounds.
    const legacy='U4-D20261210';$('seed-input').value=`https://example.test/games/unarrow/?seed=${legacy}`;$('seed-form').onsubmit({preventDefault(){}});
    assert.equal($('mode').textContent,'TIME TRIAL');assert.equal(new URL(url).searchParams.get('seed'),legacy);
    assert.equal(JSON.parse(store.get('unarrow:v3:round')).seed,legacy);
    $('start').click();const old=buildPuzzle(legacy);fire($,solve(old.arrows,old.size)[0]);
    frames.length=0;$=setup();assert.equal($('mode').textContent,'TIME TRIAL');assert.equal($('left').textContent,String(old.arrows.length-1));
    $('new').click();assert.match(new URL(url).searchParams.get('seed'),/^U8-H-[0-9A-HJKMNP-TV-Z]{6}$/);
    // Loading is real worker state; errors restore controls and do not replace the board.
    // Reserved U8 seeds work synchronously without a Worker, including all board sizes.
    for(const [d,n,count] of [['easy',8,12],['medium',10,18],['hard',14,28],['evil',18,42]]){
      const seed=seedFromNumber(d,0);$('seed-input').value=seed;$('seed-form').onsubmit({preventDefault(){}});
      assert.equal($('mode').textContent,d.toUpperCase());assert.equal($('progress').max,count);assert.equal($('board').attrs.viewBox,`-.48 -.48 ${n-.04} ${n-.04}`);
      const b=buildPuzzle(seed),moves=solve(b.arrows,n);$('start').click();fire($,moves[0]);frames.length=0;$=setup();assert.equal($('left').textContent,String(count-1));
      for(const id of moves.slice(1))fire($,id);flush();assert.equal($('result').hidden,false);assert.equal($('progress').value,count);assert.equal($('result-arrows').textContent,String(count));assert.equal($('errors').textContent,'0');
      $('next').click();assert.equal(difficultyForSeed(new URL(url).searchParams.get('seed')),d);assert.equal($('ready').hidden,false);
    }
    const workers=[];assign('setTimeout',()=>0);assign('clearTimeout',()=>{});assign('Worker',class {constructor(){workers.push(this);}postMessage(seed){this.seed=seed;}terminate(){this.closed=true;}});
    const before=new URL(url).searchParams.get('seed');$('seed-input').value='7-B00000';$('seed-form').onsubmit({preventDefault(){}});
    assert.equal($('loading-panel').hidden,false);assert.equal($('board').inert,true);assert.equal($('status').textContent,'Making a mess…');
    workers[0].onerror();assert.equal($('loading-panel').hidden,true);assert.equal(new URL(url).searchParams.get('seed'),before);assert.match($('status').textContent,/Could not prepare/);
    $('seed-input').value='7-B00001';$('seed-form').onsubmit({preventDefault(){}});assert.equal($('loading-panel').hidden,false);
    const foreground=workers.find(w=>w.seed==='U7-B00001'&&!w.closed);assert.ok(foreground);const next=buildPuzzle('U7-000000');foreground.onmessage({data:{seed:foreground.seed,puzzle:{...next,seed:foreground.seed}}});
    assert.equal($('loading-panel').hidden,true);assert.equal($('ready').hidden,false);assert.equal($('progress').value,0);
    // Switch from a pending Evil generation to an immediate Medium board. Late
    // Evil callbacks must not change URL, DOM, save or selected difficulty.
    $('seed-input').value=seedFromNumber('evil',100);$('seed-form').onsubmit({preventDefault(){}});
    const stale=workers.find(w=>w.seed===seedFromNumber('evil',100)&&!w.closed);assert.ok(stale);
    $('seed-input').value=seedFromNumber('medium',0);$('seed-form').onsubmit({preventDefault(){}});
    assert.ok(stale.closed);stale.onmessage({data:{seed:stale.seed,puzzle:{...buildPuzzle(seedFromNumber('evil',0)),seed:stale.seed}}});
    assert.equal($('mode').textContent,'MEDIUM');assert.equal($('progress').max,18);assert.equal(new URL(url).searchParams.get('seed'),seedFromNumber('medium',0));assert.equal(JSON.parse(store.get('unarrow:v3:round')).seed,seedFromNumber('medium',0));
    // A failed switch returns to the committed round, not the failed difficulty.
    $('seed-input').value=seedFromNumber('evil',101);$('seed-form').onsubmit({preventDefault(){}});
    const badWorker=workers.find(w=>w.seed===seedFromNumber('evil',101)&&!w.closed);assert.ok(badWorker);badWorker.onerror();
    assert.equal($('mode').textContent,'MEDIUM');assert.equal($('loading-panel').hidden,true);
    $('new').click();const pending=workers.find(w=>!w.closed);assert.ok(pending);assert.equal(difficultyForSeed(pending.seed),'medium');
  }finally{for(const [k,d] of original){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}
});
