import test from 'node:test';
import assert from 'node:assert/strict';
import {createSound} from '../client/audio.mjs';

function rig(state='suspended'){
 let enabled=true,clock=0,contexts=0,warnings=[],started=[],stopped=[],resumes=[];
 const param=()=>({setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}});
 const node=(kind)=>({kind,connect(){},disconnect(){this.disconnected=true}});
 const source=kind=>Object.assign(node(kind),{frequency:param(),start(t){started.push({source:this,t})},stop(t){stopped.push({source:this,t})}});
 const ctx={state,currentTime:1,sampleRate:48000,destination:{},createGain:()=>Object.assign(node('gain'),{gain:param()}),createOscillator:()=>source('oscillator'),createBufferSource:()=>source('noise'),createBiquadFilter:()=>Object.assign(node('filter'),{frequency:param(),Q:{}}),createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}),resume(){return new Promise((resolve,reject)=>resumes.push({resolve,reject}))}};
 const sound=createSound({enabled:()=>enabled,contextFactory:()=>{contexts++;return ctx},now:()=>clock,warn:e=>warnings.push(e)});
 return {sound,ctx,started,stopped,resumes,warnings,get contexts(){return contexts},set enabled(v){enabled=v},set clock(v){clock=v},async resume(){ctx.state='running';resumes.at(-1).resolve();await Promise.resolve()}};
}
test('no audio context on load or mute; unlock on gesture only',()=>{const r=rig();r.sound.play('shot');assert.equal(r.contexts,0);r.enabled=false;r.sound.unlock();r.sound.play('shot');assert.equal(r.contexts,0);r.enabled=true;r.sound.unlock();assert.equal(r.contexts,1)});
test('first sound waits for resume and context is reused',async()=>{const r=rig();r.sound.unlock();r.sound.play('preview');assert.equal(r.started.length,0);await r.resume();assert.equal(r.started.length,1);r.sound.unlock();r.sound.play('shot');assert.deepEqual(r.started.map(x=>x.source.kind),['oscillator','noise','oscillator']);assert.equal(r.contexts,1)});
test('interrupted context retries on gesture',async()=>{const r=rig('interrupted');r.sound.unlock();r.sound.play('bonk');r.sound.unlock();assert.equal(r.resumes.length,2);await r.resume();assert.equal(r.started.length,2);r.resumes[0].resolve();await Promise.resolve();assert.equal(r.started.length,2)});
test('cancel clears pending sound and stops playing voices',async()=>{const r=rig();r.sound.unlock();r.sound.play('shot');r.sound.cancel();await r.resume();assert.equal(r.started.length,0);r.sound.play('victory');assert.equal(r.started.length,3);r.sound.cancel();assert.equal(r.stopped.filter(x=>x.t===undefined).length,3);assert.ok(r.started.every(x=>x.source.disconnected))});
test('stale queued sounds are dropped',async()=>{const r=rig();r.sound.unlock();r.sound.play('bonk');r.clock=1000;await r.resume();assert.equal(r.started.length,0)});
test('mute during resume does not play queued effects',async()=>{const r=rig();r.sound.unlock();r.sound.play('preview');r.enabled=false;await r.resume();assert.equal(r.started.length,0);r.enabled=true;r.sound.unlock();assert.equal(r.started.length,0)});
test('bounded voices and completed sources are disconnected',()=>{const r=rig('running');r.sound.unlock();for(let i=0;i<20;i++)r.sound.play('shot');assert.equal(r.started.length,40);assert.equal(r.stopped.filter(x=>x.t===undefined).length,24);const last=r.started.at(-1).source;last.onended();assert.equal(last.disconnected,true);r.sound.cancel();assert.ok(r.started.every(x=>x.source.disconnected))});
test('unsupported or rejected audio does not break gameplay and warns once',async()=>{const warnings=[];const s=createSound({contextFactory:()=>null,warn:e=>warnings.push(e)});s.unlock();s.unlock();s.play('shot');assert.equal(warnings.length,1);const r=rig();r.sound.unlock();r.resumes[0].reject(Error('blocked'));await Promise.resolve();assert.equal(r.warnings.length,1);r.sound.unlock();r.sound.play('preview');await r.resume();assert.equal(r.started.length,1)});

test('spatial parameters survive deferred resume, pan moves toward the exit',async()=>{const r=rig(),pans=[];r.ctx.createStereoPanner=()=>({pan:{setValueAtTime(v){pans.push(['start',v])},linearRampToValueAtTime(v){pans.push(['end',v])}},connect(){},disconnect(){}});r.sound.unlock();r.sound.play('shot',{pan:-.3,toPan:.85,pitch:783.99,length:7});await r.resume();assert.deepEqual(pans,[['start',-.3],['end',.85],['start',-.3],['end',.85]]);assert.equal(r.started.length,2)});
test('stereo panner optional, sound falls back to mono',()=>{const r=rig('running');r.sound.unlock();r.sound.play('shot',{pan:-.5,toPan:1,pitch:523.25,length:2});assert.equal(r.started.length,2);assert.equal(r.warnings.length,0)});
