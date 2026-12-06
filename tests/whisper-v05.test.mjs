import test from 'node:test';
import assert from 'node:assert/strict';
import {RATE,PROFILES,encode,decode,probeFrame,frameSamples,resample} from '../public/whisper/modem.mjs';
import {LiveReceiver} from '../public/whisper/live.mjs';
const sample=n=>Uint8Array.from({length:n},(_,i)=>(i*73+19)&255);
const names=['trained','trained2','trained8'];
for(const name of names){
  test(`${name}: wire v1 CRC, length and guard intervals`,()=>{
    for(const n of [0,1,2,23,256]){
      const a=sample(n),x=encode(a,name),h=probeFrame(x),r=decode(x);
      assert.equal(x.length,frameSamples(n,name));assert.equal(h.wireVersion,1);assert.equal(r.wireVersion,1);assert.equal(r.profile,name);assert.deepEqual(r.payload,a);
      assert.equal(r.training.length,12);assert.ok(r.training.every(t=>Number.isFinite(t.toneDbfs)&&Number.isFinite(t.residualDbfs)));
      const p=PROFILES[name];assert.ok(x.subarray(h.bodyStart+p.active,h.bodyStart+p.samples).every(v=>v===0));
    }
  });
  test(`${name}: live decode at 48kHz and 44.1kHz with leading silence`,()=>{
    const a=sample(64),x=encode(a,name);
    for(const rate of [48000,44100]){
      const y=rate===RATE?x:Float32Array.from({length:Math.round(x.length*rate/RATE)},(_,i)=>{const p=i*RATE/rate,j=Math.floor(p);return (x[j]||0)*(1-p+j)+(x[j+1]||0)*(p-j);});
      const z=new Float32Array(y.length+Math.floor(rate*.7));z.set(y,Math.floor(rate*.7));const live=new LiveReceiver(rate);let packet;
      for(let i=0;i<z.length;i+=2048){const e=live.push(z.subarray(i,i+2048));if(e?.type==='packet'){packet=e;break;}}
      assert.deepEqual(packet?.result.payload,a);assert.equal(packet.result.reusedHeader,true);assert.equal(packet.detected,1);assert.equal(packet.failed,0);assert.equal(packet.lastStage,'crc valid');assert.ok(packet.windowsWithSync>0);
    }
  });
}
test('legacy frame still reports v0, no training',()=>{for(const name of ['robust','fast','burst','wide','guarded','low']){const r=decode(encode(sample(23),name));assert.equal(r.wireVersion,0);assert.equal(r.training,null);}});
test('trained body with erased data fails CRC or FEC',()=>{const x=encode(sample(64),'trained'),h=probeFrame(x);x.fill(0,h.bodyStart,h.endSample);assert.throws(()=>decode(x,RATE,h),/no valid frame/);});
test('trained header with erased training rejected',()=>{const x=encode(sample(23),'trained'),h=probeFrame(x);x.fill(0,4800+4800+960,4800+4800+960+1440*12);assert.equal(probeFrame(x),null);assert.throws(()=>decode(x),/no valid frame/);});
test('silent capture reports no sync; partial preamble is not a valid header',()=>{const r=new LiveReceiver(RATE);const silence=r.push(new Float32Array(RATE));assert.equal(silence.type,'scan');assert.equal(silence.lastStage,'no sync candidate');assert.equal(silence.detected,0);const x=encode(sample(23),'trained'),d={};assert.equal(probeFrame(x.slice(0,RATE/2),RATE,d),null);assert.ok(d.bestSyncScore>.5);assert.match(d.stage,/waiting for valid header/);});
test('strong synthetic multipath: trained profiles decode 256 bytes',()=>{const a=sample(256);for(const name of names){const x=encode(a,name);let seed=42;const y=Float32Array.from({length:x.length+4800},(_,i)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return .035*((x[i]||0)+.9*(x[i-125]||0)-.65*(x[i-237]||0)+.45*(x[i-419]||0)-.3*(x[i-752]||0))+.003*(2*seed/4294967296-1);});assert.deepEqual(decode(y).payload,a);}});
