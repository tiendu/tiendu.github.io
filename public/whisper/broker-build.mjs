import {fingerprint as legacy} from './nearby-build.mjs';
export const BUILD='0.9.0';
export const fingerprint=()=>({...legacy(),build:BUILD,wire:'broker-v1/robust'});
