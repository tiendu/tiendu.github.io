// Offline diagnostic CLI: extract the private ZIP locally, then pass a WAV.
// Does not emit decoded bytes (which may contain private text or PINs).
import {readFileSync} from 'node:fs';
import {readResearchWav} from '../public/whisper/research-capture.mjs';
import {findRoomHeaders,decodeRoomFrame,findCompactHeaders,decodeCompactFrame} from '../public/whisper/reliability-research.mjs';
import {findPresence} from '../public/whisper/presence-research.mjs';
const file=process.argv[2];if(!file){console.error('Usage: node tests/whisper-replay-failure.mjs failure-1.wav');process.exit(2);}
const b=readFileSync(file),{samples,rate}=readResearchWav(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
const rows=[];for(const [phy,find,decode] of [['room',findRoomHeaders,decodeRoomFrame],['compact',findCompactHeaders,decodeCompactFrame]]){const candidates=find(samples,rate);rows.push({phy,candidates:candidates.map(c=>{const p=decode(samples,rate,c);return {startSeconds:c.startSeconds,length:c.length,bootstrapSync:c.bootstrapSync,headerClockPpm:c.ppm,crcValid:!!p,decoder:p?.decoder??null,corrected:p?.corrected??null,attempts:p?.attempts??null};})});}
console.log(JSON.stringify({rate,seconds:samples.length/rate,presence:findPresence(samples,rate),rows,qualification:'Offline replay; decoded bytes omitted. No evidence of acoustic identity or authentication.'},null,2));
