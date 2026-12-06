import {LiveReceiver} from './live.mjs';
import {decode} from './modem.mjs';
import {analyzeSweep} from './channel-lab.mjs';
let receiver,done=false;
function packet(result,stats={}){done=true;self.postMessage({type:'packet',result,...stats},[result.payload.buffer]);}
self.onmessage=({data})=>{
  try{
    if(data.type==='analyze'){self.postMessage({type:'analysis',result:analyzeSweep(data.samples,data.rate)});return;}
    if(data.type==='decode-file'){packet(decode(data.samples,data.rate));return;}
    if(data.type==='start'){receiver=new LiveReceiver(data.rate);done=false;return;}
    if(!receiver||done)return;
    if(data.type==='finish'){packet(receiver.finish(),receiver.stats());return;}
    if(data.type==='samples'){
      const event=receiver.push(data.samples);
      if(event?.type==='packet')packet(event.result,{detected:event.detected,failed:event.failed});else if(event)self.postMessage(event);
    }
  }catch(e){self.postMessage({type:'error',error:e.message,...(receiver?.stats()||{})});}
};
