import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {packMessage} from '../public/whisper/broadcast-wire.mjs';
import {makeFrame,fingerprint} from '../public/whisper/broadcast-phy.mjs';
import {RoomScanner} from '../public/whisper/room-stream.mjs';
test('broadcast clean PCM round trip at both hardware rates',()=>{for(const rate of [44100,48000])for(const b of packMessage(1,1,'A','x'.repeat(32))){const pcm=makeFrame(b,rate),scan=new RoomScanner(rate);let packets=[];for(let at=0;at<pcm.length;at+=Math.floor(rate/4))packets.push(...scan.push(pcm.slice(at,at+Math.floor(rate/4)),at).packets);assert.ok(packets.some(p=>Buffer.from(p.payload).equals(Buffer.from(b))),`rate ${rate}, length ${b.length}`);}});
test('worker handshake, broadcast pages and offline assets',async()=>{const dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8'),html=read('index.html'),app=read('broadcast-app.mjs');assert.equal(html,read('link.html'));assert.match(html,/BROADCAST \/ 01002/);assert.match(read('broker-legacy.html'),/BROKER \/ 0901/);for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(html.includes(`id="${id}"`),id);for(const [,f] of read('sw.js').matchAll(/'\.\/([^']+)'/g))assert.ok(existsSync(new URL(f,dir)),f);let msg;globalThis.self={postMessage:v=>msg=v};try{await import('../public/whisper/broadcast-worker.mjs');self.onmessage({data:{kind:'hello'}});assert.deepEqual(msg.fingerprint,fingerprint());self.onmessage({data:{kind:'reset',rate:48000,epoch:1}});const b=packMessage(2,1,'A','hi')[0],pcm=makeFrame(b,48000),out=[];for(let at=0;at<pcm.length;at+=12000){self.onmessage({data:{kind:'pcm',epoch:1,start:at,samples:pcm.slice(at,at+12000)}});assert.equal(msg.kind,'pcm');out.push(...msg.packets);}assert.ok(out.some(p=>Buffer.from(p.payload).equals(Buffer.from(b))));}finally{delete globalThis.self;}});

import {BroadcastScanner} from '../public/whisper/broadcast-scanner.mjs';
test('new broadcast scanner decodes successive real modem frames without resetting',()=>{
 for(const rate of [44100,48000]){
  const a=packMessage(1,1,'A','hi')[0],b=packMessage(1,2,'A','yo')[0],first=makeFrame(a,rate),second=makeFrame(b,rate),x=new Float32Array(first.length+second.length+rate);x.set(first);x.set(second,first.length+Math.round(rate*.3));
  const scanner=new BroadcastScanner(rate),out=[];for(let at=0;at<x.length;at+=Math.floor(rate/4))out.push(...scanner.push(x.slice(at,at+Math.floor(rate/4)),at).packets);
  for(const frame of [a,b])assert.equal(out.filter(p=>Buffer.from(p.payload).equals(Buffer.from(frame))).length,1,`rate ${rate}`);
 }
});
