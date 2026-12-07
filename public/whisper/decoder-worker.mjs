import {LiveReceiver} from './live.mjs';
import {decode} from './modem.mjs';
import {bandModem} from './bands.mjs';
import {analyzeSweep} from './channel-lab.mjs';
import {analyzeQuietSpectrum} from './quiet-spectrum.mjs';
let receiver,receivers=[],done=false,expected=null,ackBuffer=null,ackLength=0,ackScan=0;
function packet(result,stats={}){done=true;self.postMessage({type:'packet',result,...stats},[result.payload.buffer]);}
self.onmessage=({data})=>{
  try{
    if(data.type==='analyze-quiet'){self.postMessage({type:'analysis',result:analyzeQuietSpectrum(data.samples,data.rate)});return;}
    if(data.type==='analyze'){self.postMessage({type:'analysis',result:analyzeSweep(data.samples,data.rate)});return;}
    if(data.type==='decode-file'){packet(decode(data.samples,data.rate));return;}
    if(data.type==='start'){receivers=(data.bands??['compatible']).map(b=>new LiveReceiver(data.rate,b));receiver=receivers[0];done=false;expected=data.expected??null;ackBuffer=expected?new Float32Array(Math.ceil(data.rate*7)):null;ackLength=ackScan=0;return;}
    if(!receiver||done)return;
    if(data.type==='finish'){packet(receiver.finish(),receiver.stats());return;}
    if(data.type==='samples'){
      if(expected){
        const rate=receiver.rate,modem=bandModem(expected.band),a=data.samples;
        if(a.length>=ackBuffer.length){ackBuffer.set(a.subarray(a.length-ackBuffer.length));ackLength=ackBuffer.length;}
        else {const excess=Math.max(0,ackLength+a.length-ackBuffer.length);if(excess){ackBuffer.copyWithin(0,excess,ackLength);ackLength-=excess;}ackBuffer.set(a,ackLength);ackLength+=a.length;}
        ackScan+=a.length;
        if(ackScan>=rate*.12&&ackLength>=modem.fastAckSamples(expected.config)*rate/48000-rate*.18){
          ackScan=0;const r=modem.matchFastAck(ackBuffer.subarray(0,ackLength),rate,expected.token,expected.config);
          if(r){done=true;self.postMessage({type:'fast-ack',result:r});return;}
        }
      }
      for(const r of receivers){const event=r.push(data.samples);if(event?.type==='packet'){packet({...event.result,band:r.band},r.stats());break;}else if(event)self.postMessage({...event,band:r.band});}
    }
  }catch(e){self.postMessage({type:'error',error:e.message,...(receiver?.stats()||{})});}
};
