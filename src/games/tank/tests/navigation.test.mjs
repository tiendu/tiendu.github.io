import test from 'node:test';
import assert from 'node:assert/strict';
import { exitPrompt, isSameTabClick, replayAvailability } from '../client/presentation.mjs';

test('solo navigation warns during play and stage transitions, not after game over',()=>{
 for(const status of ['playing','clear']){
  assert.match(exitPrompt('solo',{status}),/progress will be lost/);
  assert.match(exitPrompt('solo',{status},'restart'),/^Restart/);
 }
 assert.equal(exitPrompt('solo',{status:'over'}),null);
 assert.equal(exitPrompt('menu',null),null);
});
test('online departure warns in lobby, game over, and active match',()=>{
 assert.match(exitPrompt('online',null),/online room/);
 assert.match(exitPrompt('online',{status:'over'}),/online room/);
 assert.match(exitPrompt('online',{status:'playing'}),/room can keep playing/);
});
test('only an unmodified same-tab link click triggers the leave path',()=>{
 assert.equal(isSameTabClick({button:0}),true);
 for(const key of ['metaKey','ctrlKey','shiftKey','altKey','defaultPrevented'])assert.equal(isSameTabClick({button:0,[key]:true}),false);
 for(const button of [1,2])assert.equal(isSameTabClick({button}),false);
});


test('play again is available immediately after solo defeat, not during play',()=>{
 assert.deepEqual(replayAvailability('solo',true,false,null,null,0),{visible:true,enabled:true,message:''});
 assert.equal(replayAvailability('solo',false,false,null,null,0).visible,false);
});
test('online rematches require the current host and two connected humans',()=>{
 assert.equal(replayAvailability('online',true,true,'a','a',2).enabled,true);
 assert.equal(replayAvailability('online',true,true,'a','a',1).enabled,false);
 assert.match(replayAvailability('online',true,true,'a','b',2).message,/host/);
 assert.equal(replayAvailability('online',true,false,'a','a',2).visible,false);
});
