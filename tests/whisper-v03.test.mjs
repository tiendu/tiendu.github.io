import test from 'node:test';
import assert from 'node:assert/strict';
import {encode,decode,crc32,fecEncode,fecDecode,fft,resample,RATE} from '../public/whisper/modem.mjs';
test('CRC-32 check vector',()=>assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926));
test('FEC with single bit error in partial block',()=>{let a=Uint8Array.of(1,2,3,4,5);let b=fecEncode(a);b[8]^=0x80;let r=fecDecode(b);assert.deepEqual(r.data,a);assert.equal(r.corrected,1);});
test('FFT inverse',()=>{let a=Float64Array.of(1,2,3,4,5,6,7,8),b=new Float64Array(8),copy=a.slice();fft(a,b);fft(a,b,true);a.forEach((v,i)=>assert.ok(Math.abs(v-copy[i])<1e-9));});
for(const p of ['robust','fast','burst'])test(`${p} roundtrip`,()=>{const data=new TextEncoder().encode('Tiếng Việt / acoustic test');const x=encode(data,p),y=new Float32Array(x.length+6341);y.set(x,6341);const r=decode(y);assert.deepEqual(r.payload,data);assert.equal(r.profile,p);});
test('44.1 kHz input',()=>{const data=Uint8Array.of(0,1,2,255);const x=encode(data);const y=Float32Array.from({length:Math.round(x.length*44100/RATE)},(_,i)=>{const p=i*RATE/44100,j=Math.floor(p),f=p-j;return (x[j]||0)*(1-f)+(x[j+1]||0)*f;});assert.deepEqual(decode(y,44100).payload,data);});
test('silence and truncation rejected',()=>{assert.throws(()=>decode(new Float32Array(RATE)));const x=encode(new Uint8Array(100));assert.throws(()=>decode(x.slice(0,x.length/2)));});

import {LiveReceiver} from '../public/whisper/live.mjs';
import {probeFrame} from '../public/whisper/modem.mjs';
test('header probe finds body size before body arrives',()=>{const x=encode(new Uint8Array(256),'robust');const h=probeFrame(x.subarray(0,RATE));assert.equal(h.bytes,256);assert.equal(h.profile,'robust');assert.ok(h.endSample>RATE);});
for(const p of ['robust','fast','burst'])test(`live ${p} receiver with leading silence and arbitrary chunks`,()=>{const data=new TextEncoder().encode('Live test / Việt Nam');const x=encode(data,p),y=new Float32Array(x.length+RATE*4+333);y.set(x,RATE*4+333);const r=new LiveReceiver(RATE);let event,packet;for(let i=0;i<y.length;i+=2048){event=r.push(y.subarray(i,i+2048));if(event?.type==='packet'){packet=event.result;break;}}assert.deepEqual(packet?.payload,data);});
test('live 44.1 kHz reception',()=>{const data=new TextEncoder().encode('44.1 live');const x=encode(data,'fast'),y=Float32Array.from({length:Math.round(x.length*44100/RATE)},(_,i)=>{const p=i*RATE/44100,j=Math.floor(p),f=p-j;return (x[j]||0)*(1-f)+(x[j+1]||0)*f;});const r=new LiveReceiver(44100);let packet;for(let i=0;i<y.length;i+=1024){const e=r.push(y.subarray(i,i+1024));if(e?.type==='packet'){packet=e.result;break;}}assert.deepEqual(packet?.payload,data);});
test('manual finish works before scan interval',()=>{const data=Uint8Array.of(42);const r=new LiveReceiver(RATE);r.push(encode(data,'burst'));assert.deepEqual(r.finish().payload,data);});

function channel(x,{gain=1,scale=1,hum=0,noise=0,echo=0}={}){let seed=42;return Float32Array.from({length:Math.round(x.length*scale)+4800},(_,i)=>{const t=i/scale,j=Math.floor(t),f=t-j;seed=(Math.imul(seed,1664525)+1013904223)>>>0;return gain*((x[j]||0)*(1-f)+(x[j+1]||0)*f+echo*(x[j-133]||0))+hum*Math.sin(2*Math.PI*180*i/RATE)+noise*(seed/4294967296*2-1);});}
const sample=Uint8Array.from({length:256},(_,i)=>(i*73+19)&255);
test('weak packet with strong low-frequency interference',()=>{const r=decode(channel(encode(sample,'fast'),{gain:.008,hum:.06,noise:.001}));assert.deepEqual(r.payload,sample);});
for(const scale of [1.0005,.999,1.002])test(`burst clock drift ${scale}`,()=>{const r=decode(channel(encode(sample,'burst'),{scale,gain:.06,noise:.002}));assert.deepEqual(r.payload,sample);assert.ok(r.attempts>0);assert.ok(r.meanConfidence>=0&&r.meanConfidence<=1);});
test('noise-only never produces a valid packet',()=>assert.throws(()=>decode(channel(new Float32Array(RATE),{noise:.03,hum:.03}))));
test('damaged burst payload is not accepted',()=>{const x=encode(sample,'burst');x.fill(0,Math.round(.9*RATE),Math.round(1.4*RATE));assert.throws(()=>decode(x));});

test('live burst with drift and weak signal',()=>{const r=new LiveReceiver(RATE);const x=channel(encode(sample,'burst'),{scale:1.002,gain:.06,noise:.002});let packet;for(let i=0;i<x.length;i+=2048){const e=r.push(x.subarray(i,i+2048));if(e?.type==='packet'){packet=e.result;break;}}assert.deepEqual(packet?.payload,sample);});
