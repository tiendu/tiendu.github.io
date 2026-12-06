import {LiveReceiver} from './live.mjs';
let receiver,done=false;
function packet(result){done=true;self.postMessage({type:'packet',result},[result.payload.buffer]);}
self.onmessage=({data})=>{
  if(data.type==='start'){receiver=new LiveReceiver(data.rate);done=false;return;}
  if(!receiver||done)return;
  try{
    if(data.type==='finish'){packet(receiver.finish());return;}
    if(data.type==='samples'){
      const event=receiver.push(data.samples);
      if(event?.type==='packet')packet(event.result);else if(event)self.postMessage(event);
    }
  }catch(e){self.postMessage({type:'error',error:e.message});}
};
