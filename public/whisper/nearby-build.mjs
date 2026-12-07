import {roomFingerprint} from './room-stream.mjs';
export const BUILD='0.8.1';
export const fingerprint=()=>({...roomFingerprint(),build:BUILD,wire:'nearby-room-v2'});
