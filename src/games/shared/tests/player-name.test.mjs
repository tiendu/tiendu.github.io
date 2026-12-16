import test from 'node:test';
import assert from 'node:assert/strict';
import {loadPlayerName,requirePlayerName} from '../client/player-name.mjs';

function fixture(value='') {
  const data = new Map(), messages = [];
  const storage = {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
  const field = {value, focused:false, invalid:false, focus(){this.focused=true;},
    setAttribute(){this.invalid=true;},removeAttribute(){this.invalid=false;}};
  const require = game=>requirePlayerName(field,message=>messages.push(message),game,storage);
  return {data,storage,field,messages,require};
}

test('fresh profiles have no default display name',()=>{
  const {storage}=fixture();
  for(const game of ['rummy','six','number'])assert.equal(loadPlayerName(game,storage),'');
});
test('blank, whitespace, invisible and oversized names do not start a game',()=>{
  for(const value of ['', '   ', '\u200b\u0000', 'a'.repeat(17)]){
    const f=fixture(value);assert.equal(f.require('rummy'),'');assert(f.field.focused);assert(f.field.invalid);
    assert.equal(f.messages.length,1);assert.equal(f.data.size,0);
  }
});
test('Unicode names normalize and persist independently by game',()=>{
  const f=fixture('  Tie\u0302n   Du  ');assert.equal(f.require('six'),'Tiên Du');
  assert.equal(f.field.value,'Tiên Du');assert.equal(loadPlayerName('six',f.storage),'Tiên Du');
  assert.equal(loadPlayerName('rummy',f.storage),'');
  f.field.value='😀'.repeat(16);assert.equal(f.require('number'),'😀'.repeat(16));
  f.field.value='😀'.repeat(17);assert.equal(f.require('number'),'');
});
test('storage failure does not prevent a valid name',()=>{
  const f=fixture('Tien');const broken={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
  assert.equal(loadPlayerName('number',broken),'');
  assert.equal(requirePlayerName(f.field,()=>assert.fail(),'number',broken),'Tien');
});
