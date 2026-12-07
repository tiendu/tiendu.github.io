import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {captureRateInfo} from '../public/whisper/research-capture.mjs';
import {researchBands} from '../public/whisper/ultrasonic.mjs';
const dir=new URL('../public/whisper/',import.meta.url),read=f=>readFileSync(new URL(f,dir),'utf8');
test('capture gate agrees with PHY and does not treat resampling as recovery',()=>{
  for(const rate of [32000,40000,44100,48000,96000])assert.deepEqual(captureRateInfo(rate,rate).availableCenters,researchBands(rate));
  assert.deepEqual(captureRateInfo(48000,44100).availableCenters,[18500,19500]);
  assert.match(captureRateInfo(48000,32000,19500).error,/48000 Hz.*32000 Hz/);
  assert.match(captureRateInfo(44100,48000,20500).error,/20500 Hz/);
  assert.equal(captureRateInfo(48000,undefined,19500).error,null);
  assert.equal(captureRateInfo(48000,0).trackSampleRate,null);
  assert.equal(captureRateInfo(48000,44100,19500).error,null);
});
test('research UI has one primary action per idle role and collapsed advanced options',()=>{
  const html=read('ultrasonic.html'),app=read('ultrasonic-app.mjs');
  for(const id of ['tx-tab','rx-tab','tx-test','run-test','record','capture-info','copy','capture-rate'])assert.ok(html.includes(`id="${id}"`),id);
  assert.ok(html.includes('id="tx-panel" hidden'));
  assert.ok(!/<details[^>]*\bopen\b/.test(html));
  assert.ok(html.indexOf('id="record"')<html.indexOf('id="rx-center"'));
  assert.ok(html.indexOf('id="run-test"')<html.indexOf('id="mode"'));
  for(const [,id] of app.matchAll(/\$\('([^']+)'\)/g))assert.ok(html.includes(`id="${id}"`),id);
  assert.ok(read('sw.js').includes("'v0713'"));
});
test('mock UI capture failure is copyable, low-rate mic check works, context fallback disclosed',async()=>{
  const html=read('ultrasonic.html'),nodes={};
  for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes[id]={id,value:'',textContent:'',hidden:false,disabled:false,options:[],files:[],parentElement:{dataset:{}},setAttribute(){},get selectedOptions(){return this.options.filter(o=>o.value===this.value);}};
  for(const [,id,body] of html.matchAll(/<select id="([^"]+)">([\s\S]*?)<\/select>/g)){
    const options=[...body.matchAll(/<option(?: value="([^"]+)")?( selected)?>([^<]+)<\/option>/g)].map(([,value,selected,label])=>({value:value??label,selected:!!selected,disabled:false}));nodes[id].options=options;nodes[id].value=(options.find(o=>o.selected)??options[0]).value;
  }
  let rate=32000,closed=0,stopped=0,requested=null,copied=null,failContext=false,node=null;
  class Context{constructor(opts){if(opts?.sampleRate&&failContext)throw Error('unsupported context rate');this.sampleRate=opts?.sampleRate??44100;}resume(){return Promise.resolve();}close(){closed++;return Promise.resolve();}createMediaStreamSource(){return {connect:n=>n,disconnect(){}};}createScriptProcessor(){return node={connect:n=>n,disconnect(){},onaudioprocess:null};}createGain(){return {gain:{value:0},connect:n=>n,disconnect(){}};}}
  const track={getSettings:()=>({sampleRate:rate,echoCancellation:false}),stop(){stopped++;},addEventListener(){}};
  const nav={userAgent:'mock',mediaDevices:{getSupportedConstraints:()=>({sampleRate:true,echoCancellation:true}),getUserMedia:async opts=>{requested=opts;return {getAudioTracks:()=>[track],getTracks:()=>[track]};}},clipboard:{writeText:async text=>{copied=JSON.parse(text);}}};
  const oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{value:nav,configurable:true});globalThis.document={getElementById:id=>nodes[id]};globalThis.window={AudioContext:Context,addEventListener(){}};
  try{
    await import('../public/whisper/ultrasonic-app.mjs');
    assert.equal(nodes['capture-rate'].value,'native');nodes['capture-rate'].value='48000';await nodes.record.onclick();assert.equal(nodes.copy.disabled,false);assert.match(nodes.status.textContent,/32000 Hz/);await nodes.copy.onclick();assert.equal(copied.type,'research-error');assert.equal(copied.captureRate.contextSampleRate,48000);assert.equal(copied.captureRate.trackSampleRate,32000);assert.deepEqual(requested.audio.sampleRate,{ideal:48000});assert.equal(stopped,1);assert.equal(closed,1);
    nodes.kind.value='mic';nodes.kind.onchange();await nodes.record.onclick();node.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(2048)},outputBuffer:{getChannelData:()=>new Float32Array(2048)}});nodes.stop.onclick();await nodes.copy.onclick();assert.equal(copied.captureHealth.status,'all-zero');assert.equal(copied.type,'microphone-diagnostics');assert.deepEqual(copied.captureRate.availableCenters,[]);assert.equal(stopped,2);
    rate=48000;failContext=true;await nodes.record.onclick();nodes.stop.onclick();await nodes.copy.onclick();assert.equal(copied.captureRate.contextSampleRate,44100);assert.equal(copied.audioDiagnostics.contextFallback,'unsupported context rate');assert.equal(stopped,3);
    nodes['tx-tab'].onclick();assert.equal(nodes['tx-panel'].hidden,false);assert.equal(nodes['rx-panel'].hidden,true);
  }finally{delete globalThis.document;delete globalThis.window;if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;}
});
