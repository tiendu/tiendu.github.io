import test from 'node:test';
import assert from 'node:assert/strict';
import { joystickDirection, shouldSendInput, installGestureGuard } from '../client/input.mjs';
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


test('gesture guard cancels Safari zoom only during active gameplay', () => {
 const root = new EventTarget();
 const attrs = new Set();
 root.hasAttribute = name => attrs.has(name);
 installGestureGuard(root);
 const cancelled = type => !root.dispatchEvent(new Event(type, { cancelable: true }));
 assert.equal(cancelled('gesturestart'), false);
 attrs.add('data-playing');
 assert.equal(cancelled('gesturestart'), true);
 assert.equal(cancelled('gesturechange'), true);
 // Ordinary multitouch and pointer events must still reach the controls.
 for (const type of ['touchstart', 'touchmove', 'pointerdown', 'pointermove', 'click']) assert.equal(cancelled(type), false);
 attrs.add('data-menu-open');
 assert.equal(cancelled('gesturestart'), false);
 assert.equal(cancelled('gesturechange'), false);
 attrs.delete('data-menu-open');
 attrs.delete('data-playing');
 assert.equal(cancelled('gesturestart'), false);
});
