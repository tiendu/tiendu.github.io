import test from 'node:test';
import assert from 'node:assert/strict';
import { dpadDirection, joystickDirection, shouldSendInput, installGestureGuard } from '../client/input.mjs';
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


test('inverted T maps four keys, with empty top corners and outside neutral',()=>{
 const r={left:10,top:20,width:120,height:80};
 for(const [x,y,dir] of [[70,40,0],[110,80,1],[70,80,2],[30,80,3],[30,40,-1],[110,40,-1],[9,80,-1],[130,80,-1],[70,100,-1],[70,19,-1]]) assert.equal(dpadDirection(r,x,y),dir);
 assert.equal(dpadDirection({...r,width:0},70,80),-1);
 assert.equal(dpadDirection({...r,height:0},70,80),-1);
});
test('captured thumb can roll across the inverted T without retaining stale direction',()=>{
 const r={left:0,top:0,width:90,height:60};
 assert.deepEqual([[45,15],[45,45],[75,45],[75,15],[45,15],[15,45],[45,45],[45,61]].map(([x,y])=>dpadDirection(r,x,y)),[0,2,1,-1,0,3,2,-1]);
});
test('inverted T seams are deterministic and hit zones follow scaled bounds',()=>{
 for(const scale of [.5,1,2]){
  const r={left:11,top:17,width:90*scale,height:60*scale};
  for(const [x,y,dir] of [[30,0,0],[60,0,-1],[30,30,2],[60,30,1],[0,30,3],[90,30,-1],[45,60,-1]]) assert.equal(dpadDirection(r,r.left+x*scale,r.top+y*scale),dir);
 }
});
