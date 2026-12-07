import test from 'node:test';
import assert from 'node:assert/strict';
import {BroadcastScannerCore} from '../public/whisper/broadcast-scanner-core.mjs';
import {toneContrast} from '../public/whisper/broadcast-tone.mjs';
import {Peer} from '../public/whisper/broadcast-peer.mjs';
const rate=48000;
// Mock acquisition and body decoder; real PCM tests live in the PHY suite.
function rig({candidates=[],decode=()=>({payload:[1]}),captureFailure=false,valid=()=>true}={}){
 let cursor=0,scans=0,decodes=0;const events=[];
 const s=new BroadcastScannerCore(rate,{captureFailure,find:(x,r,d)=>{scans++;const offset=cursor-x.length;return candidates.filter(c=>c.at>=offset&&c.at+2.2*r<=cursor).map(c=>({startSeconds:(c.at-offset)/r,length:c.length,score:1}));},decode:(x,r,c)=>{decodes++;return decode(x,r,c);},seconds:n=>n/4,valid,measure:()=>[{hz:18000,contrastDb:12}]});
 function push(seconds=.25,skip=0){cursor+=skip;const x=new Float32Array(Math.round(seconds*rate)),at=cursor;cursor+=x.length;const result=s.push(x,at);events.push(result);return result;}
 function until(t){while(cursor<t*rate)push();return events;}
 return {s,push,until,events,get scans(){return scans;},get decodes(){return decodes;}};
}
test('broadcast rejects wrong length before waiting for body',()=>{const h=rig({candidates:[{at:0,length:64},{at:rate,length:9}]});h.until(5);assert.equal(h.events.reduce((n,x)=>n+x.packets.length,0),1);assert.ok(h.events.some(x=>x.acquisition.lengthRejected>0));});
test('wrong candidate does not block later valid header or consume its samples',()=>{const h=rig({candidates:[{at:0,length:20},{at:rate,length:9}],decode:(_x,_r,c)=>c.length===9?{payload:[9]}:null});h.until(7);assert.deepEqual(h.events.flatMap(x=>x.packets).map(x=>x.payload[0]),[9]);assert.equal(h.events.flatMap(x=>x.failures).length,1);assert.equal(h.decodes,2);});
test('duplicate header scans do not cause repeated decode or delivery',()=>{const h=rig({candidates:[{at:rate,length:12}]});h.until(7);assert.ok(h.scans>1);assert.equal(h.decodes,1);assert.ok(h.events.some(x=>x.acquisition.duplicateCandidates>0));});
test('gap discards pending candidates and restarts acquisition',()=>{const h=rig({candidates:[{at:0,length:20},{at:6*rate,length:9}]});h.until(3);assert.equal(h.s.pending.length,1);const x=h.push(.25,3*rate);assert.equal(x.gap,true);assert.equal(h.s.pending.length,0);h.until(10);assert.equal(h.events.flatMap(x=>x.packets).length,1);});
test('failure PCM is opt-in, copied from buffer; diagnostics always available',()=>{for(const captureFailure of [false,true]){const h=rig({candidates:[{at:rate,length:12}],decode:()=>null,captureFailure});h.until(5);const [f]=h.events.flatMap(x=>x.failures);assert.ok(f);assert.equal(f.samples instanceof Float32Array,captureFailure);assert.equal(f.tones[0].hz,18000);assert.equal(f.outcome,'crc-miss');}});
test('CRC-valid but wrong protocol payload does not count as delivered',()=>{const h=rig({candidates:[{at:rate,length:12}],valid:()=>false});h.until(5);assert.equal(h.events.flatMap(x=>x.packets).length,0);assert.ok(h.events.some(x=>x.acquisition.invalidPayload===1));});
test('candidate queue and storage remain bounded in noise',()=>{const h=rig({candidates:Array.from({length:50},(_,i)=>({at:i*rate/5,length:20})),decode:()=>null});h.until(20);assert.ok(h.s.pending.length<=8);assert.ok(h.s.used<=12*rate);assert.ok(h.s.resolved.length<=64);});
test('per-tone contrast distinguishes a burst from other tones',()=>{const x=Float32Array.from({length:rate},(_,i)=>i<rate/2?.01*Math.sin(2*Math.PI*18500*i/rate):0);const rows=toneContrast(x,rate);assert.equal(rows.length,4);const a=rows.find(t=>t.hz===18500);assert.ok(a.peakDbfs>-50);assert.ok(a.peakDbfs>rows[0].peakDbfs+25);});
test('configurable TX receive interval leaves existing round-robin intact',async()=>{let t=0;const times=[];const io={available:()=>true,generation:()=>0,busy:()=>false,send:async()=>times.push(t)};let p;p=new Peer(io,{sender:1,copies:2,gapMs:3000,random:()=>0,pause:async ms=>{t+=ms;},event:e=>{if(e.type==='completed')p.stop();}});const run=p.run();p.enqueue('A','hi');await run;assert.equal(times.length,2);assert.ok(times[1]-times[0]>=3300);});
