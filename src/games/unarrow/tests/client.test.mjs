import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUnarrow } from '../client/main.mjs';
import { buildPuzzle, solve } from '../puzzle-v3.mjs';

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
  const store=new Map(),frames=[];let url='https://example.test/games/unarrow/',clock=1000,interval=0;const original=new Map();
  const assign=(k,v)=>{if(!original.has(k))original.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,writable:true,configurable:true});};
  const setup=()=>{const nodes=new Map(),root=new Element();root.querySelector=s=>{if(!nodes.has(s))nodes.set(s,new Element());return nodes.get(s);};assign('document',{querySelector:()=>root,createElementNS:()=>new Element(),activeElement:null});mountUnarrow();return k=>root.querySelector(`[data-${k}]`);};
  const flush=()=>{let rounds=0;while(frames.length){assert.ok(rounds++<1000);clock+=50;const batch=frames.splice(0);for(const f of batch)f(clock);}};
  const fire=($,id)=>{const g=$('board').children.find(n=>n.attrs['aria-label']?.startsWith(`Arrow ${id+1},`));assert.ok(g,`missing arrow ${id}`);g.click();};
  try{
    assign('localStorage',{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)});assign('location',{get href(){return url;}});assign('history',{replaceState:(_,__,v)=>{url=v;}});assign('matchMedia',()=>({matches:false}));assign('performance',{now:()=>clock});assign('requestAnimationFrame',fn=>{frames.push(fn);});assign('setInterval',()=>++interval);assign('clearInterval',()=>{});assign('navigator',{});
    let $=setup();assert.equal($('left').textContent,'6');fire($,0);assert.equal($('errors').textContent,'1');for(const id of [1,4,3,5,2,0])fire($,id);flush();assert.equal($('result').hidden,false);assert.equal($('time').textContent,'—');
    $('next').click();assert.equal($('ready').hidden,false);assert.equal($('board').style.visibility,'hidden');assert.equal($('time').textContent,'00:00.00');const p=buildPuzzle(new URL(url).searchParams.get('seed')),order=solve(p.arrows,p.size);
    fire($,order[0]);assert.equal($('left').textContent,String(p.arrows.length));$('start').click();fire($,order[0]);assert.equal($('left').textContent,String(p.arrows.length-1));
    // Reload: accepted shots are committed, including in-flight animations.
    frames.length=0;$=setup();assert.equal($('left').textContent,String(p.arrows.length-1));assert.equal($('ready').hidden,true);
    for(const id of order.slice(1))fire($,id);flush();assert.equal($('result').hidden,false);assert.equal($('errors').textContent,'0');assert.equal(JSON.parse(store.get('unarrow:v3:stats')).clears,1);
    $=setup();assert.equal($('result').hidden,false);assert.equal(JSON.parse(store.get('unarrow:v3:stats')).clears,1);
    $('replay').click();assert.equal($('ready').hidden,false);assert.equal($('left').textContent,String(p.arrows.length));
  }finally{for(const [k,d] of original){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}
});
