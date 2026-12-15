import test from 'node:test';
import assert from 'node:assert/strict';
import { floatingPad, FLOAT_TRAVEL, createControls, joystickDirection, shouldSendInput, installGestureGuard } from '../client/input.mjs';
import { stageAnnouncement, connectionStatus, readPreferences } from '../client/presentation.mjs';
const rect = { left: 20, top: 40, width: 100, height: 100 };
test('joystick snaps in four directions; center has radial dead zone', () => {
  for (const [x,y,dir] of [[70,50,0],[110,90,1],[70,130,2],[30,90,3],[70,90,-1],[75,95,-1],[78,90,1]]) assert.equal(joystickDirection(rect,x,y),dir);
});
test('joystick keeps tracking outside captured socket and handles empty geometry',()=>{
  assert.equal(joystickDirection(rect,300,90),1);
  assert.equal(joystickDirection({...rect,width:0},70,90),-1);
});
test('corner hysteresis holds previous valid direction only',()=>{
  assert.equal(joystickDirection(rect,110,48,1),1);
  assert.equal(joystickDirection(rect,110,48,3),0);
  assert.equal(joystickDirection(rect,78,50,1),0);
});
test('transition announcement is derived from authoritative stage and remaining time',()=>{
  assert.deepEqual(stageAnnouncement({stage:5,status:'clear',nextIn:2.9},false),{title:'STAGE 5 CLEAR',text:'NEXT 6 · DESTROY ENEMY HQ · 3s'});
  assert.equal(stageAnnouncement({stage:6,status:'playing'},true).text,'DESTROY ENEMY HQ');
  assert.equal(stageAnnouncement({stage:6,status:'playing'},false),null);
  assert.equal(stageAnnouncement({stage:6,status:'over'},true),null);
});
test('connection indicator reports freshness without pretending to measure latency',()=>{
  assert.equal(connectionStatus({connected:true,hasWorld:true,age:100}),'LIVE');
  assert.equal(connectionStatus({connected:true,hasWorld:true,age:1500}),'SYNC DELAY');
  assert.equal(connectionStatus({connected:false,joined:true}),'RECONNECTING');
  assert.equal(connectionStatus({error:true}),'OFFLINE');
});
test('preferences are strict booleans and tolerate unavailable storage',()=>{
  assert.deepEqual(readPreferences(()=>'{"sound":true,"haptics":true,"leftHanded":true}'),{sound:true,haptics:true,leftHanded:true});
  for(const read of [()=>{throw Error('blocked');},()=>'{',()=>null,()=>'{"sound":"false"}']) assert.deepEqual(readPreferences(read),{sound:false,haptics:false,leftHanded:false});
});
test('narrow hysteresis resists tiny diagonal jitter without sticking to old direction',()=>{
 assert.equal(joystickDirection(rect,110,39,1),0);
 assert.equal(joystickDirection(rect,110,45,1),1);
 assert.equal(joystickDirection(rect,110,29,1),0);
 assert.equal(joystickDirection(rect,30,90,1),3);
 assert.equal(joystickDirection(rect,70,90,1),-1);
});

test('online control changes are sent before the heartbeat, with a rate limit',()=>{
 const left={dir:3,fire:false},right={dir:1,fire:false};
 assert.equal(shouldSendInput(right,left,34),false);
 assert.equal(shouldSendInput(right,left,35),true);
 assert.equal(shouldSendInput(right,right,64),false);
 assert.equal(shouldSendInput(right,right,65),true);
 assert.equal(shouldSendInput({...right,fire:true},right,35),true);
});


test('gesture guard blocks browser zoom and editing only during active gameplay', () => {
 const root = new EventTarget();
 const attrs = new Set();
 root.hasAttribute = name => attrs.has(name);
 installGestureGuard(root);
 const blocked = ['gesturestart','gesturechange','gestureend','selectstart','contextmenu','dragstart','copy','cut','paste'];
 const cancelled = (type, count=0, cancelable=true) => {
  const event = new Event(type, { cancelable });
  Object.defineProperty(event, 'touches', { value: { length: count } });
  return !root.dispatchEvent(event);
 };
 for (const type of blocked) assert.equal(cancelled(type), false, type);
 attrs.add('data-playing');
 for (const type of blocked) {
  assert.equal(cancelled(type), true, type);
  assert.equal(cancelled(type,0,false), false, type);
 }
 for (const type of ['pointerdown','pointermove','pointerup','click','touchend']) assert.equal(cancelled(type,3), false, type);
 for (const type of ['touchstart','touchmove']) {
  for (const count of [0,1,2]) assert.equal(cancelled(type,count), false, type);
  for (const count of [3,4]) assert.equal(cancelled(type,count), true, type);
 }
 attrs.add('data-menu-open');
 for (const type of blocked) assert.equal(cancelled(type), false, type);
 assert.equal(cancelled('touchstart',3), false);
 attrs.delete('data-menu-open');
 attrs.delete('data-playing');
 for (const type of blocked) assert.equal(cancelled(type), false, type);
 assert.equal(cancelled('touchmove',3), false);
});


test('floating pad starts neutral at any touchdown and emits cardinal directions',()=>{
 for(const [x,y] of [[10,20],[230,105],[-20,-30]]){
  const start={x,y,dir:-1};
  for(const [dx,dy,dir] of [[0,0,-1],[7,0,-1],[8,0,1],[0,-8,0],[-8,0,3],[0,8,2]])
   assert.equal(floatingPad(start,x+dx,y+dy).dir,dir);
  assert.deepEqual(start,{x,y,dir:-1});
 }
});
test('floating pad has separate activation/release thresholds and diagonal hysteresis',()=>{
 const start={x:0,y:0,dir:-1};
 const right=floatingPad(start,10,0);
 assert.equal(floatingPad(right,6,0).dir,1);
 assert.equal(floatingPad(right,4,0).dir,-1);
 assert.equal(floatingPad(right,12,-13).dir,1);
 assert.equal(floatingPad(right,5,-16).dir,0);
 assert.equal(floatingPad(right,-12,0).dir,3);
 assert.equal(floatingPad(start,4,4).dir,-1);
});
test('long drag follows thumb; reversing does not require original touchdown',()=>{
 let state=floatingPad({x:0,y:0,dir:-1},500,0);
 assert.equal(state.dir,1);
 assert.equal(state.x,500-FLOAT_TRAVEL);
 assert.equal(floatingPad(state,500,0).dir,1);
 state=floatingPad(state,500-FLOAT_TRAVEL-9,0);
 assert.equal(state.dir,3);
 state=floatingPad(state,state.x,state.y+100);
 assert.equal(state.dir,2);
 assert.ok(Math.abs(state.y-72)<1e-9);
});

test('floating pointer capture keeps FIRE independent and clears state on reset',()=>{
 class Element extends EventTarget {
  constructor(control){super();this.dataset=control?{control}:{};this.attrs=new Set();this.captured=new Set();this.style={setProperty(){}};this.clientWidth=200;this.clientHeight=100;this.clientLeft=this.clientTop=0;}
  getBoundingClientRect(){return {left:10,top:20,width:200,height:100};}
  setAttribute(n){this.attrs.add(n);}
  removeAttribute(n){this.attrs.delete(n);}
  hasAttribute(n){return this.attrs.has(n);}
  toggleAttribute(n,v){if(v)this.attrs.add(n);else this.attrs.delete(n);}
  setPointerCapture(id){this.captured.add(id);}
  hasPointerCapture(id){return this.captured.has(id);}
  releasePointerCapture(id){this.captured.delete(id);}
 }
 const win=new EventTarget(),doc=new EventTarget(),pad=new Element(),fire=new Element('fire');
 win.matchMedia=()=>({matches:false});win.screen={};doc.hasFocus=()=>true;doc.hidden=false;
 const root={querySelector:s=>s==='[data-move-pad]'?pad:fire,querySelectorAll:()=>[fire]};
 const oldWindow=globalThis.window,oldDocument=globalThis.document;
 globalThis.window=win;globalThis.document=doc;
 try {
  const controls=createControls(root,()=>true);
  const pointer=(el,type,id,x,y)=>{const event=new Event(type,{cancelable:true});Object.assign(event,{pointerId:id,pointerType:'touch',button:0,clientX:x,clientY:y});el.dispatchEvent(event);};
  pointer(pad,'pointerdown',1,75,80);
  assert.equal(pad.hasAttribute('data-engaged'),true);
  assert.deepEqual(controls.read(),{dir:-1,fire:false});
  pointer(pad,'pointermove',1,89,80);
  pointer(fire,'pointerdown',2,300,80);
  assert.deepEqual(controls.read(),{dir:1,fire:true});
  pointer(pad,'pointerdown',3,100,100); // an extra contact cannot steal the pad
  pointer(pad,'pointermove',3,100,0);
  assert.deepEqual(controls.read(),{dir:1,fire:true});
  pointer(pad,'pointermove',1,500,80); // long drag beyond the original pad
  pointer(pad,'pointermove',1,460,80); // reverse near the shifted origin
  assert.deepEqual(controls.read(),{dir:3,fire:true});
  pointer(pad,'pointercancel',1,460,80);
  assert.deepEqual(controls.read(),{dir:-1,fire:true});
  assert.equal(pad.hasAttribute('data-engaged'),false);
  pointer(pad,'pointerdown',4,40,90);
  pointer(pad,'pointermove',4,40,70);
  assert.deepEqual(controls.read(),{dir:0,fire:true});
  controls.reset();
  assert.deepEqual(controls.read(),{dir:-1,fire:false});
  assert.equal(pad.hasAttribute('data-engaged'),false);
  assert.equal(pad.hasPointerCapture(4),false);
  assert.equal(fire.hasPointerCapture(2),false);
 } finally {globalThis.window=oldWindow;globalThis.document=oldDocument;}
});
