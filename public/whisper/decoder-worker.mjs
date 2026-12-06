import {LiveReceiver} from './live.mjs';
import {decode} from './modem.mjs';
import {analyzeSweep} from './channel-lab.mjs';
import {analyzeQuietSpectrum} from './quiet-spectrum.mjs';
let receiver,receivers=[],done=false;
function packet(result,stats={}){done=true;self.postMessage({type:'packet',result,...stats},[result.payload.buffer]);}
self.onmessage=({data})=>{
  try{
    if(data.type==='analyze-quiet'){self.postMessage({type:'analysis',result:analyzeQuietSpectrum(data.samples,data.rate)});return;}
    if(data.type==='analyze'){self.postMessage({type:'analysis',result:analyzeSweep(data.samples,data.rate)});return;}
    if(data.type==='decode-file'){packet(decode(data.samples,data.rate));return;}
    if(data.type==='start'){receivers=(data.bands??['compatible']).map(b=>new LiveReceiver(data.rate,b));receiver=receivers[0];done=false;return;}
    if(!receiver||done)return;
    if(data.type==='finish'){packet(receiver.finish(),receiver.stats());return;}
    if(data.type==='samples'){
      for(const r of receivers){const event=r.push(data.samples);if(event?.type==='packet'){packet({...event.result,band:r.band},r.stats());break;}else if(event)self.postMessage({...event,band:r.band});}
    }
  }catch(e){self.postMessage({type:'error',error:e.message,...(receiver?.stats()||{})});}
};
