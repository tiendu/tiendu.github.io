import {WORLD_VERSION,compatibleWorld} from '../core/maps.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {newRoom,joinRoom,reconcileHost,startRoom,acceptInput,advanceRoom,snapshot,INPUT_TTL,restoreRoom} from '../server/session.mjs';
function fixture(){let n=0;const r=newRoom({room:'123456',id:'r',token:'creator',expires:10000});const uuid=()=>String(++n);const join=(name,token='',key='')=>joinRoom(r,{name,token,key},uuid);return {r,join};}
test('room reserves creator seat, limits four and keeps identity on reconnect',()=>{const {r,join}=fixture();const guest=join('G');join('H');join('I');assert.throws(()=>join('J'));const host=join('Host','creator');assert.equal(r.host,host.id);assert.throws(()=>join('K'));assert.equal(join('ignored','',guest.key),guest);assert.ok(!JSON.stringify(snapshot(r,new Set())).includes(guest.key+'"'));});
test('host-only start, two connected humans, no new seats mid-match',()=>{const {r,join}=fixture(),a=join('A','creator'),b=join('B'),online=new Set([a.id,b.id]);assert.throws(()=>startRoom(r,b.id,online,2));assert.throws(()=>startRoom(r,a.id,new Set([a.id]),2));startRoom(r,a.id,online,2);assert.equal(r.world.players.length,2);assert.throws(()=>join('Late'));assert.equal(join('A','',a.key).id,a.id);reconcileHost(r,new Set([b.id]));assert.equal(r.host,b.id);});
test('commands scoped to round and authenticated seat; stale or offline input becomes neutral',()=>{const {r,join}=fixture(),a=join('A','creator'),b=join('B'),online=new Set([a.id,b.id]);startRoom(r,a.id,online,2);const inputs=new Map();assert.equal(acceptInput(r,a.id,{round:0,dir:0,fire:false},0,inputs),false);assert.equal(acceptInput(r,'intruder',{round:1,dir:0,fire:false},0,inputs),false);assert.throws(()=>acceptInput(r,a.id,{round:1,dir:8,fire:true},0,inputs));acceptInput(r,a.id,{round:1,dir:0,fire:false,x:1000},0,inputs);const p=r.world.players[0],y=p.y;advanceRoom(r,online,inputs,1);assert.ok(p.y<y);const moved=p.y;advanceRoom(r,online,inputs,INPUT_TTL+1);assert.ok(p.y<moved);for(let i=0;i<30;i++)advanceRoom(r,online,inputs,INPUT_TTL+2+i*34);assert.equal(p.y,y-1);assert.equal(p.cellMove,null);assert.equal(advanceRoom(r,new Set(),inputs,500),false);});

test('old geometry checkpoints return to the lobby without losing room identities',()=>{
 const {r,join}=fixture(),a=join('A','creator'),b=join('B'),online=new Set([a.id,b.id]);
 startRoom(r,a.id,online,3);assert.ok(compatibleWorld(r.world));
 assert.equal(snapshot(r,online).geometry,WORLD_VERSION);
 const good=JSON.parse(JSON.stringify(r));assert.deepEqual(restoreRoom(good),r);
 const old=JSON.parse(JSON.stringify(r));delete old.world.geometry;old.world.tiles=Array(399).fill(0);
 restoreRoom(old);assert.equal(old.world,null);assert.equal(old.round,r.round+1);
 assert.deepEqual(old.players,r.players);assert.equal(old.host,r.host);
 startRoom(old,a.id,online,4);assert.ok(compatibleWorld(old.world));
 assert.equal(compatibleWorld({...old.world,tiles:Array(399).fill(0)}),false);
});

test('old geometry and legacy bot matches return to the lobby; human-only rooms can restart',()=>{
 const {r,join}=fixture(),a=join('A','creator'),b=join('B'),online=new Set([a.id,b.id]);
 startRoom(r,a.id,online,7);const version2=structuredClone(r);version2.world.geometry=3;
 restoreRoom(version2);assert.equal(version2.world,null);assert.equal(version2.round,r.round+1);assert.deepEqual(version2.players,r.players);
 const bots=structuredClone(r);bots.world.players.push({id:'bot:0',bot:true});restoreRoom(bots);assert.equal(bots.world,null);
 startRoom(bots,a.id,online,8);assert.equal(bots.world.players.length,2);assert.ok(bots.world.players.every(p=>!p.bot));
});
test('four connected humans fill all four seats with no generated allies',()=>{
 const {r,join}=fixture(),a=join('A','creator'),b=join('B'),c=join('C'),d=join('D');
 const online=new Set([a.id,b.id,c.id,d.id]);startRoom(r,a.id,online,17);
 assert.deepEqual(r.world.players.map(p=>p.id),[a.id,b.id,c.id,d.id]);
 assert.ok(r.world.players.every(p=>!Object.hasOwn(p,'bot')));
});
