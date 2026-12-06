import test from 'node:test';
import assert from 'node:assert/strict';
import {RATE,PROFILES,encode,decode,probeFrame,frameSamples,wav} from '../public/whisper/modem.mjs';
import {LiveReceiver} from '../public/whisper/live.mjs';
import {makeSweep,analyzeSweep,readWav,FREQUENCIES} from '../public/whisper/channel-lab.mjs';
const sample=n=>Uint8Array.from({length:n},(_,i)=>(i*73+19)&255);
for(const profile of ['wide','guarded','low']){
  test(`${profile}: padded bit packing, exact duration and CRC`,()=>{
    for(const n of [0,1,2,3,20,23,256]){const a=sample(n),x=encode(a,profile);assert.equal(x.length,frameSamples(n,profile));const r=decode(x);assert.equal(r.profile,profile);assert.deepEqual(r.payload,a);}
  });
  test(`${profile}: live receiver reuses validated header`,()=>{
    const a=sample(64),x=encode(a,profile),r=new LiveReceiver(RATE);let packet;
    for(let i=0;i<x.length;i+=2048){const e=r.push(x.subarray(i,i+2048));if(e?.type==='packet'){packet=e;break;}}
    assert.deepEqual(packet?.result.payload,a);assert.equal(packet.result.reusedHeader,true);assert.equal(packet.detected,1);assert.equal(packet.failed,0);
  });
}
test('guarded tone uses 4 ms active + 2 ms silence',()=>{const x=encode(sample(20),'guarded'),h=probeFrame(x);assert.equal(PROFILES.guarded.samples,288);assert.equal(PROFILES.guarded.active,192);assert.ok(x.subarray(h.bodyStart+192,h.bodyStart+288).every(v=>v===0));});
test('old profiles exact frame length',()=>{for(const p of ['robust','fast','burst'])assert.equal(frameSamples(256,p),encode(sample(256),p).length);});
test('validated header reused; damaged body fails CRC',()=>{const x=encode(sample(256),'burst'),h=probeFrame(x);assert.equal(decode(x,RATE,h).reusedHeader,true);x.fill(0,h.bodyStart+100,h.bodyStart+RATE);assert.throws(()=>decode(x,RATE,h),/no valid frame/);});
test('one damaged frame counted once; next valid frame succeeds',()=>{const a=encode(sample(20),'burst'),h=probeFrame(a);a.fill(0,h.bodyStart,h.endSample);const b=encode(sample(23),'wide');const x=new Float32Array(a.length+RATE+b.length);x.set(a);x.set(b,a.length+RATE);const r=new LiveReceiver(RATE);let packet,retries=0;for(let i=0;i<x.length;i+=2048){const e=r.push(x.subarray(i,i+2048));if(e?.type==='retry')retries++;if(e?.type==='packet'){packet=e;break;}}assert.deepEqual(packet?.result.payload,sample(23));assert.equal(retries,1);assert.equal(packet.detected,2);assert.equal(packet.failed,1);});
test('PCM16 WAV import roundtrip',()=>{const x=encode(sample(23),'wide'),r=readWav(wav(x));assert.equal(r.rate,RATE);assert.deepEqual(decode(r.samples,r.rate).payload,sample(23));assert.throws(()=>readWav(new ArrayBuffer(44)));});
test('frequency sweep with leading silence and attenuation',()=>{const pre=makeSweep(),x=new Float32Array(pre.length+12345);x.set(pre.map(v=>v*.025),12345);const r=analyzeSweep(x);assert.equal(r.tones.length,19);assert.deepEqual(r.tones.map(t=>t.frequencyHz),FREQUENCIES);for(const t of r.tones){assert.ok(Math.abs(t.toneDbfs-20*Math.log10(.65*.025/Math.SQRT2))<.4);assert.ok(t.relativeDb>-.4);assert.ok(t.toneToQuietDb>20);}});
test('sweep rejects unrelated packet or truncated sweep',()=>{assert.throws(()=>analyzeSweep(encode(sample(20),'robust')),/marker/);assert.throws(()=>analyzeSweep(makeSweep().slice(0,RATE*4)),/incomplete/);});
