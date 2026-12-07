// Control-only compact PHY; DATA always uses the measured room PHY.
import {makePresence,KNOCK} from './presence-research.mjs';
import {N,parse} from './nearby-wire.mjs';
import {makeRoomFrame,roomFrameSeconds,makeCompactFrame,compactFrameSeconds} from './reliability-research.mjs';
export const isControl=type=>type!==N.UP&&type!==N.GROUP;
export const frameGuard=(type,phy)=>type===N.BEACON&&phy==='room'?1.5:.5;
export const choosePhy=(type,bytes,requested='compact')=>requested==='compact'&&isControl(type)&&bytes<=32?'compact':'room';
export function nearbyFrameSeconds(type,bytes,requested='compact'){const phy=choosePhy(type,bytes,requested);return (phy==='compact'?compactFrameSeconds(bytes):roomFrameSeconds(bytes))+frameGuard(type,phy);}
export function makeNearbyFrame(bytes,rate,{phy='compact'}={}){if(phy==='presence'||phy==='knock'){if(bytes.length)throw Error('Invalid signature');return phy==='knock'?makePresence(rate,KNOCK):makePresence(rate);}const p=parse(bytes);if(!p)throw Error('Invalid nearby packet');phy=choosePhy(p.type,bytes.length,phy);return (phy==='compact'?makeCompactFrame:makeRoomFrame)(bytes,rate,frameGuard(p.type,phy));}
export const joinWindowMs=phy=>phy==='compact'?8500:14500;
// Reserve worst-case nickname, receiver scan/turnaround latency, and jitter.
export const canJoinNow=(beacon,now,joinBytes,backoffMs=0)=>!!beacon&&Number.isInteger(beacon.seq)&&['compact','room'].includes(beacon.phy)&&Number.isFinite(beacon.seen)&&now>=beacon.seen&&now-beacon.seen+backoffMs+nearbyFrameSeconds(N.JOIN,joinBytes,beacon.phy)*1000+1800<=joinWindowMs(beacon.phy);
