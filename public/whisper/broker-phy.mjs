import {makePresence,KNOCK} from './presence-research.mjs';
import {makeRoomFrame,roomFrameSeconds} from './reliability-research.mjs';
import {parse} from './broker-wire.mjs';
// Same 28ms modem and gain; larger silence margin between directions.
export const playbackSeconds=n=>roomFrameSeconds(n)+.85;
export function makeFrame(b,r,{phy='room'}={}){if(phy==='presence'||phy==='knock'){if(b.length)throw Error('Invalid signature');return makePresence(r,phy==='knock'?KNOCK:undefined);}if(!parse(b))throw Error('Invalid broker packet');const pcm=makeRoomFrame(b,r,.5),out=new Float32Array(pcm.length+Math.round(.35*r));out.set(pcm);return out;}
