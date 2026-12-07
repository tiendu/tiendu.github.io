import {findRoomHeaders,decodeRoomFrame,roomFrameSeconds} from './reliability-research.mjs';
import {parseFrame} from './broadcast-wire.mjs';
import {BroadcastScannerCore} from './broadcast-scanner-core.mjs';
import {toneContrast} from './broadcast-tone.mjs';
export class BroadcastScanner extends BroadcastScannerCore{
 constructor(rate,opts={}){super(rate,{...opts,find:findRoomHeaders,decode:decodeRoomFrame,seconds:roomFrameSeconds,valid:p=>!!parseFrame(Uint8Array.from(p.payload)),measure:toneContrast});}
}
