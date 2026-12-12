// Short, original synthesized effects. Nothing is loaded from the network.
// Context creation/resume is reserved for user gestures, never animation frames.
export function createSound({enabled=()=>true,contextFactory=()=>{
 const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
 return Audio?new Audio():null;
},now=()=>performance.now(),warn=e=>console.warn('Tangle audio:',e)}={}){
 let ctx=null,noise=null,queue=[],reported=false;
 const voices=new Set();
 const report=e=>{if(!reported){reported=true;warn(e)}};
 function release(voice,stop=false){if(!voices.delete(voice))return;voice.source.onended=null;if(stop)try{voice.source.stop()}catch{}for(const n of voice.nodes)try{n.disconnect()}catch{}}
 function cancel(){queue=[];for(const voice of [...voices])release(voice,true)}
 function flush(){if(!enabled()){cancel();return}if(ctx?.state!=='running')return;const pending=queue;queue=[];for(const {kind,at,options} of pending)if(now()-at<=600)play(kind,options)}
 function unlock(){if(!enabled())return;try{
  if(!ctx||ctx.state==='closed'){cancel();noise=null;ctx=contextFactory();if(!ctx){report('Web Audio unavailable');return}ctx.onstatechange=flush;}
  if(ctx.state==='running'){flush();return}
  // Call resume synchronously in the gesture. A second gesture may be needed
  // after iOS interruption, even if an earlier resume promise is still pending.
  const active=ctx;Promise.resolve(active.resume()).then(()=>{if(ctx===active)flush()},report);
 }catch(e){report(e)}}
 function start(source,nodes,t,end){while(voices.size>=16)release(voices.values().next().value,true);const voice={source,nodes:[source,...nodes]};voices.add(voice);source.onended=()=>release(voice);try{source.start(t);source.stop(end)}catch(e){release(voice,true);throw e}}
 function envelope(t,duration,volume,attack=.008,space={}){const gain=ctx.createGain();gain.gain.setValueAtTime(.0001,t);gain.gain.linearRampToValueAtTime(volume,t+attack);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);const nodes=[gain];if(typeof ctx.createStereoPanner==='function'&&Number.isFinite(space.pan)){const p=ctx.createStereoPanner(),clamp=x=>Math.max(-1,Math.min(1,x));p.pan.setValueAtTime(clamp(space.pan),t);p.pan.linearRampToValueAtTime(clamp(Number.isFinite(space.toPan)?space.toPan:space.pan),t+duration);gain.connect(p);p.connect(ctx.destination);nodes.push(p)}else gain.connect(ctx.destination);return nodes}
 function tone(t,duration,from,to,volume,type='sine',space={}){const o=ctx.createOscillator(),nodes=envelope(t,duration,volume,.008,space),g=nodes[0];o.type=type;o.frequency.setValueAtTime(from,t);o.frequency.exponentialRampToValueAtTime(to,t+duration);o.connect(g);start(o,nodes,t,t+duration+.012)}
 function whoosh(t,space){const duration=.15;if(!noise){noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.22),ctx.sampleRate);const data=noise.getChannelData(0);let seed=0x5eeda11;for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed/0xffffffff*2-1}}
  const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),nodes=envelope(t,duration,.105,.018,space),g=nodes[0];source.buffer=noise;filter.type='bandpass';filter.Q.value=.65;filter.frequency.setValueAtTime(1600,t);filter.frequency.exponentialRampToValueAtTime(480,t+duration);source.connect(filter);filter.connect(g);start(source,[filter,...nodes],t,t+duration+.012);const pitch=Number.isFinite(space.pitch)?space.pitch:659.25,d=Math.max(.09,Math.min(.20,.065+(space.length||4)*.013));tone(t,d,pitch,pitch,.032,'sine',space)}
 function play(kind,options={}){if(!enabled()||!ctx||ctx.state==='closed')return;if(ctx.state!=='running'){queue.push({kind,at:now(),options:{...options}});if(queue.length>4)queue.shift();return}try{const t=ctx.currentTime+.005;switch(kind){
  case 'shot':whoosh(t,options);break;
  case 'bonk':tone(t,.13,190,90,.13,'triangle',options);tone(t,.055,420,180,.035,'sine',options);break;
  case 'rebound':tone(t,.09,210,360,.035,'triangle',options);break;
  case 'victory':tone(t,.15,523.25,523.25,.075);tone(t+.09,.18,659.25,659.25,.07);tone(t+.18,.27,783.99,783.99,.075);break;
  case 'preview':tone(t,.13,660,880,.085);break;
 }}catch(e){report(e)}}
 return {unlock,play,cancel};
}
