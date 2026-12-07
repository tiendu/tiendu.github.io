import test from 'node:test';
import assert from 'node:assert/strict';
import {pcmHealth,captureWarning,captureRateInfo} from '../public/whisper/research-capture.mjs';
import {researchInternals as I,PROBE_GAIN} from '../public/whisper/ultrasonic.mjs';
import {compareResearch,makeRepeatedProbe,profileSeconds} from '../public/whisper/weak-research.mjs';
const rate=48000,center=19500,mode='chirp',payload=Uint8Array.of(1,2,3,4,5,6,7,8),expectedToken='0102030405060708',options={center,mode,repeat:3,expectedToken};
const make=(n=3)=>makeRepeatedProbe(payload,center,mode,rate,'standard',n);
const step=Math.round((profileSeconds('standard')+.35)*rate);
test('PCM health distinguishes digital silence, weak signal, clipping and normal samples',()=>{
  assert.equal(pcmHealth(new Float32Array(rate),rate).status,'all-zero');
  assert.equal(pcmHealth(Float32Array.of(1e-8,-1e-8),rate).status,'very-low-level');
  assert.equal(pcmHealth(Float32Array.of(1,-1),rate).status,'clipping');
  assert.equal(pcmHealth(Float32Array.of(NaN,0),rate).status,'invalid');
  const h=pcmHealth(Float32Array.of(.1,-.1,0,0),rate);assert.equal(h.status,'pcm-present');assert.equal(h.zeroFraction,.5);assert.equal(h.longestZeroSeconds,2/rate);
});
test('routing warning does not claim confirmed Bluetooth or measured bandwidth',()=>{
  assert.match(captureWarning(captureRateInfo(8000,8000)),/Bluetooth.*cannot confirm/);
  assert.equal(captureWarning(captureRateInfo(48000,48000)),null);
  assert.match(captureWarning(captureRateInfo(48000,48000),pcmHealth(new Float32Array(rate),rate)),/silence alone/);
});
test('three repeated probes form exactly one combined group, independent counts unchanged',()=>{
  const r=compareResearch(make(),rate,options);assert.equal(r.decoders.soft.verifiedCount,3);assert.equal(r.combining.crcValid,true);assert.equal(r.combining.verified,true);assert.deepEqual(r.combining.packet.payload,[...payload]);assert.equal(r.combining.slots.length,3);assert.equal(r.combining.recoveredWithoutIndividual,false);
});
test('combining recovers complementary strong bit errors from different repeats',()=>{
  const x=make(),bits=I.encodeBits(payload,center,mode);
  // Flip three bits in each of eight SECDED codewords per repeat, at disjoint positions.
  // No repeat contains a decodable word, but agreement across repeats does.
  for(let n=0;n<3;n++)for(const i of Array.from({length:24},(_,j)=>n*64+j)){
    const at=n*step+Math.round((I.PAD+2*I.SYNC_SLOT+i*I.SLOT)*rate);
    for(let j=0;j<Math.round(I.ACTIVE*rate);j++){const t=j/rate,[a,b]=I.shape(t,mode,1-bits[i],I.ACTIVE),phase=2*Math.PI*center*t;x[at+j]=PROBE_GAIN*(a*Math.cos(phase)-b*Math.sin(phase));}
  }
  const r=compareResearch(x,rate,options);assert.equal(r.decoders.hard.crcValid,0);assert.equal(r.decoders.soft.crcValid,0);assert.equal(r.combining.crcValid,true);assert.equal(r.combining.recoveredWithoutIndividual,true);assert.deepEqual(r.combining.packet.payload,[...payload]);
});
test('missing middle repeat never creates a third independent delivery',()=>{
  const x=make();x.fill(0,step,step*2);const r=compareResearch(x,rate,options);assert.equal(r.decoders.soft.verifiedCount,2);assert.equal(r.combining.slots.length,2);assert.equal(r.combining.crcValid,true);
});
test('wrong token and conflicting known packets cannot count as combined success',()=>{
  const x=make();const r=compareResearch(x,rate,{...options,expectedToken:'ffffffffffffffff'});assert.equal(r.combining.crcValid,false);assert.equal(r.combining.reason,'conflicting-token');
  const other=makeRepeatedProbe(Uint8Array.of(8,7,6,5,4,3,2,1),center,mode,rate);x.set(other,step);const mixed=compareResearch(x,rate,{...options,expectedToken:''});assert.equal(mixed.combining.crcValid,false);assert.equal(mixed.combining.reason,'conflicting-token');
});
test('silence cannot create a repeat group and single probe is not combined',()=>{
  assert.equal(compareResearch(new Float32Array(rate*20),rate,options).combining.crcValid,false);
  assert.equal(compareResearch(make(1),rate,{...options,repeat:1}).combining.reason,'single-probe');
});
