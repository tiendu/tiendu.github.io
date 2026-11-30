import { createWorld, step, DT } from '../core/world.mjs';
import { draw, COLORS } from './render.mjs';
import { createControls } from './input.mjs';
export function mountTank(){
 const root=document.querySelector('[data-tank]');if(!root)return;const $=s=>root.querySelector('[data-'+s+']');
 const canvas=$('canvas'),backend=(root.dataset.backend??'').replace(/\/$/,'');
 let mode='menu',world=null,previous=null,socket=null,me=null,room='',token='',key='',round=0,host=null,players=[],retry=null,attempt=0,epoch=0,joined=false,connected=false,creating=false;
 let last=performance.now(),acc=0,sendAt=0,lastStateAt=0,hudAt=0,seenEffect=0,high=0,bestStage=0,audio=null,muted=true;
 try{high=Number(localStorage.getItem('tank-high')??0)||0;bestStage=Number(localStorage.getItem('tank-stage')??0)||0;}catch{}
 const controls=createControls(root,()=>mode!=='menu'&&world?.status==='playing');
 const status=s=>$('status').textContent=s;
 const send=msg=>{if(socket?.readyState===WebSocket.OPEN&&socket.bufferedAmount<8192)socket.send(JSON.stringify(msg));};
 const storeKey=()=>`tank-room-${room}`;
 function readKey(){try{return sessionStorage.getItem(storeKey())??'';}catch{return '';}}
 function saveKey(){try{sessionStorage.setItem(storeKey(),key);}catch{}}
 function renderUI(){
  $('menu').hidden=mode!=='menu';$('room-panel').hidden=mode!=='online';$('game').hidden=!world;$('leave').hidden=mode==='menu';$('replay').hidden=mode!=='local'||world?.status!=='over';
  $('start').hidden=mode!=='online'||!connected||host!==me||!!world&&world.status!=='over';$('start').disabled=players.filter(p=>p.online).length<2;$('room-bots').max=String(Math.max(0,4-players.filter(p=>p.online).length));if(Number($('room-bots').value)>Number($('room-bots').max))$('room-bots').value=$('room-bots').max;
  $('room-code').textContent=room?'ROOM '+room:'';const crewKey=JSON.stringify([players,me,host]);if($('crew').dataset.key!==crewKey){$('crew').dataset.key=crewKey;$('crew').replaceChildren(...players.map(p=>{const li=document.createElement('li');li.textContent=p.name+(p.id===me?' (you)':'')+(p.id===host?' · host':'')+(p.online?'':' · offline');return li;}));}
  $('create').disabled=creating||!backend;$('join').disabled=creating||!backend;$('solo').disabled=creating;
 }
 function hud(){if(!world)return;const g=world;$('stage').textContent=`STAGE ${g.stage}`;$('objective').textContent=g.rules.objective==='elimination'?`ENEMIES ${Math.max(0,g.rules.total-g.killed)}`:`ENEMY HQ ${g.bases.filter(b=>b.team==='enemy'&&b.hp>0).length}`;if(mode==='local'&&g.stage>bestStage){bestStage=g.stage;try{localStorage.setItem('tank-stage',String(bestStage));}catch{}}$('score').textContent=`SCORE ${g.score} · BEST ${high} / STG ${bestStage}`;
  $('stats').replaceChildren(...g.players.map(p=>{const n=document.createElement('span');n.style.color=COLORS[p.seat];n.textContent=`P${p.seat+1}${p.id===me?' YOU':p.bot?' BOT':''} · ×${p.lives} · ${p.level+1}★`;return n;}));
  if(g.status==='over'&&mode==='local'&&g.score>high){high=g.score;try{localStorage.setItem('tank-high',String(high));}catch{}}
  $('replay').hidden=mode!=='local'||g.status!=='over';
 }
 function sound(effect){if(muted||!audio)return;try{const o=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;o.type=effect==='blast'?'sawtooth':'square';o.frequency.setValueAtTime(effect==='blast'?95:effect==='flash'?220:440,now);o.frequency.exponentialRampToValueAtTime(effect==='blast'?35:85,now+.09);gain.gain.setValueAtTime(.025,now);gain.gain.exponentialRampToValueAtTime(.001,now+.11);o.connect(gain).connect(audio.destination);o.start();o.stop(now+.12);}catch{}}
 $('sound').onclick=async()=>{muted=!muted;if(!muted){try{audio??=new AudioContext();await audio.resume();}catch{muted=true;}}$('sound').textContent=muted?'SOUND OFF':'SOUND ON';$('sound').setAttribute('aria-pressed',String(!muted));if(world?.status==='playing')canvas.focus();};
 function effects(){for(const e of world?.effects??[])if(e.id>seenEffect){seenEffect=e.id;sound(e.type);}}
 function setWorld(g,r){if(r!==round||!world||g?.tick<world.tick){previous=null;seenEffect=0;}else previous=world;round=r;world=g;lastStateAt=performance.now();if(!previous&&g)seenEffect=Math.max(0,...g.effects.map(e=>e.id));effects();hud();renderUI();}
 function startLocal(){const n=Number($('humans').value),bots=Math.min(4-n,Number($('bots').value));mode='local';me='local:0';world=createWorld(Array.from({length:n},(_,i)=>'local:'+i),bots,crypto.getRandomValues(new Uint32Array(1))[0]);previous=null;seenEffect=0;acc=0;controls.reset();status('');renderUI();hud();canvas.focus();}
 $('humans').onchange=()=>{for(const o of $('bots').options)o.disabled=Number(o.value)+Number($('humans').value)>4;if($('bots').selectedOptions[0]?.disabled)$('bots').value='0';};$('solo').onclick=startLocal;$('replay').onclick=startLocal;
 function reset(){epoch++;clearTimeout(retry);if(socket){send({type:'leave'});socket.close();socket=null;}controls.reset();mode='menu';world=previous=null;me=host=null;room=token=key='';players=[];joined=connected=false;attempt=0;round=0;creating=false;history.replaceState(null,'',location.pathname);renderUI();status('');}
 $('leave').onclick=reset;
 function connect(){
  if(!backend)return status('Online backend not configured.');const generation=epoch;const url=new URL(backend);url.protocol=url.protocol==='https:'?'wss:':'ws:';url.pathname=url.pathname.replace(/\/$/,'')+'/tank/rooms/'+room;
  const ws=new WebSocket(url);socket=ws;connected=false;renderUI();status('Connecting…');
  ws.onopen=()=>{if(ws!==socket)return;send({type:'join',name:$('name').value.trim()||'Player',key,token});};
  ws.onmessage=e=>{if(ws!==socket||generation!==epoch)return;let msg;try{msg=JSON.parse(e.data);}catch{return;}
   if(msg.type==='error'){status(msg.error);if(!connected){ws.close(1000,'Join failed');}return;}
   if(msg.type==='identity'){me=msg.you;key=msg.key;saveKey();token='';joined=connected=true;attempt=0;status('');renderUI();}
   if(msg.type==='state'){const starting=!!msg.world&&(!world||round!==msg.round);host=msg.host;players=msg.players;setWorld(msg.world,msg.round);if(starting)canvas.focus();}
  };
  ws.onclose=e=>{if(ws!==socket||generation!==epoch)return;connected=false;controls.reset();renderUI();if(joined&&![1000,1001,1008].includes(e.code)&&attempt<8){status('Connection lost · reconnecting…');retry=setTimeout(connect,Math.min(8000,750*2**attempt++));}else status(e.reason||'Disconnected. Leave and rejoin with the room code.');};
  ws.onerror=()=>{if(ws===socket)status('Room connection failed.');};
 }
 function enter(code,hostToken=''){mode='online';room=code;token=hostToken;key=readKey();history.replaceState(null,'',location.pathname+'?room='+code);connect();}
 $('create').onclick=async()=>{if(creating||!backend)return;creating=true;renderUI();const generation=epoch;try{const res=await fetch(backend+'/tank/rooms',{method:'POST'});if(!res.ok)throw Error('Room unavailable ('+res.status+').');const {room,token}=await res.json();if(generation===epoch)enter(room,token);}catch(e){status(e.message);}finally{creating=false;renderUI();}};
 $('join').onclick=()=>{const code=$('code').value.trim();if(!/^\d{6}$/.test(code))return status('Enter a six-digit room code.');enter(code);};
 $('invite').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);status('Invite copied.');}catch{status('Copy the room URL from the address bar.');}};
 $('start').onclick=()=>send({type:'start',bots:Number($('room-bots').value)});
 const invited=new URLSearchParams(location.search).get('room');if(/^\d{6}$/.test(invited??''))$('code').value=invited;
 if(!backend)status('Online rooms not configured. Local play is available.');
 function frame(now){const delta=Math.min(.15,(now-last)/1000);last=now;
  if(world&&mode==='local'){acc+=delta;while(acc>=DT){const inputs=Object.fromEntries(world.players.filter(p=>!p.bot).map(p=>[p.id,controls.read(p.seat)]));step(world,inputs);effects();acc-=DT;}if(now-hudAt>150){hud();hudAt=now;}}
  if(mode==='online'&&connected&&now-sendAt>=65){sendAt=now;send({type:'input',round,...controls.read(0)});}
  if(world)draw(canvas,world,me,mode==='online'?previous:null,Math.min(1,(now-lastStateAt)/100));requestAnimationFrame(frame);
 }
 renderUI();requestAnimationFrame(frame);
}
