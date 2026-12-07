import {makeRoomFrame,roomFrameSeconds} from './reliability-research.mjs';
import {waveformFingerprint} from './diagnostic-research.mjs';
import {packMessage,parseFrame} from './broadcast-wire.mjs';
export const BUILD='0.10.0';
export const playbackSeconds=n=>roomFrameSeconds(n)+.85;
export function makeFrame(b,r){if(!parseFrame(b))throw Error('Invalid broadcast frame');const pcm=makeRoomFrame(b,r,.5),out=new Float32Array(pcm.length+Math.round(.35*r));out.set(pcm);return out;}
export const fingerprint=()=>({build:BUILD,wire:'broadcast-v1/robust',fixture:waveformFingerprint(makeFrame(packMessage(1,1,'A','hi')[0],48000),48000)});
