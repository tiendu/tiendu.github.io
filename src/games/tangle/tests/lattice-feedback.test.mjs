import test from 'node:test';
import assert from 'node:assert/strict';
import {checkpointLeg,createLatticeFeedback} from '../client/lattice-feedback.mjs';

const ray={length:1,stops:[0,7,16],at:s=>[8-s,0]};
test('sparse inward ray guides to the actual next checkpoint, not a virtual ring node',()=>{
 const leg=checkpointLeg(ray,0,9);
 assert.deepEqual(leg.from,[7,0]);assert.deepEqual(leg.target,[0,0]);
 assert.ok(leg.points.length>2);assert.deepEqual(leg.points.at(-1),leg.target);
 assert.equal(checkpointLeg(ray,-1,9),null);
});
test('outward ray ends inside viewport with no invented checkpoint',()=>{
 const m={length:1,stops:[0,10],at:s=>[7+s,0]};
 const leg=checkpointLeg(m,0,9);
 assert.equal(leg.target,null);assert.ok(leg.points.every(p=>Math.hypot(...p)<=9.35));
});
test('angular guide follows the actual arc and terminal checkpoint',()=>{
 const m={length:2,stops:[0,Math.PI],at:s=>[2*Math.cos((s-2)/2),2*Math.sin((s-2)/2)]};
 const leg=checkpointLeg(m,0,4);
 assert.ok(leg.points.every(p=>Math.abs(Math.hypot(...p)-2)<1e-9));
 assert.deepEqual(leg.points.at(-1),leg.target);
 assert.deepEqual(checkpointLeg(m,1,4),{from:leg.target,points:[leg.target],target:null});
});
test('preview is reused, bonk supersedes preview, clear removes all passive feedback',()=>{
 const groups=new Set(),classes=new Set();
 const create=()=>({attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(...children){this.children.push(...children);},remove(){groups.delete(this);}});
 const svg={ownerDocument:{createElementNS:create},querySelector:()=>({after:g=>groups.add(g)})};
 const blocker={classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}};
 const fx=createLatticeFeedback(svg);
 fx.showPreview(ray,0,9);const first=[...groups][0];assert.equal(first.attrs['pointer-events'],'none');
 fx.showPreview(ray,0,9);assert.equal([...groups][0],first);
 fx.bonk(ray,0,9,blocker);assert.equal(groups.size,1);assert.ok(classes.has('lattice-blocker'));assert.ok(!groups.has(first));
 fx.showPreview(ray,1,9);assert.equal(groups.size,1);
 fx.clearPreview();assert.equal(groups.size,1);
 fx.clear();assert.equal(groups.size,0);assert.equal(classes.size,0);
});
