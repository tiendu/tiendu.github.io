import {roomFingerprint} from './room-stream.mjs';
import {makeCompactFrame} from './reliability-research.mjs';
import {waveformFingerprint} from './diagnostic-research.mjs';
export const BUILD='0.8.2';
export const fingerprint=()=>({...roomFingerprint(),build:BUILD,wire:'nearby-room-v2/dual-phy',compact:waveformFingerprint(makeCompactFrame(Uint8Array.of(17,1,2,3,0,255,0,1,1,4,65),48000),48000)});
