import { WIDTH, HEIGHT, WORLD_VERSION, compatibleWorld } from '../core/maps.mjs';
import { createWorld, step, DT, DIRS, NEUTRAL } from '../core/world.mjs';
import { draw, COLORS } from './render.mjs';
import { createControls, shouldSendInput, installGestureGuard, InputBuffer } from './input.mjs';
import { connectionStatus, stageAnnouncement, readPreferences, stageResultRows, isSameTabClick, exitPrompt, replayAvailability } from './presentation.mjs';
import { NET_VERSION, decodeState } from '../core/network.mjs';
import { LocalPrediction, NetStats } from './netplay.mjs';
import { roomSocketURL, sendRoomMessage, requestRoom } from './transport.mjs';
export function mountTank(){
 const root=document.querySelector('[data-tank]');if(!root)return;const $=s=>root.querySelector('[data-'+s+']');
 installGestureGuard(root);
 const canvas=$('canvas'),backend=(root.dataset.backend??'').replace(/\/$/,'');
 let mode='menu',world=null,previous=null,socket=null,me=null,room='',token='',key='',round=0,host=null,players=[],retry=null,attempt=0,epoch=0,joined=false,connected=false,creating=false;
 canvas.width=WIDTH*32;canvas.height=HEIGHT*32;
 let soloPrevious=null,lastInput=null;
 const prediction=new LocalPrediction(),net=new NetStats();
 let decoded=null,networkReady=false,inputSeq=0,resyncAt=-Infinity,pingAt=-Infinity,pingSeq=0,pendingPing=null,debug=false;
 let localShot=null,fireHeld=false,confirmedShot=-Infinity;
 const suppressed=new Set(),encoder=new TextEncoder();
 let last=performance.now(),acc=0,sendAt=-Infinity,lastStateAt=0,hudAt=0,seenEffect=0,high=0,bestStage=0,audio=null;
 let paused=false,menuOpen=false,announcementUntil=0,connectionError=false,stale=false,overAt=null;
 const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
 const preferences=readPreferences(()=>localStorage.getItem('tank-preferences'));
 try{high=Number(localStorage.getItem('tank-high-v'+WORLD_VERSION)??0)||0;bestStage=Number(localStorage.getItem('tank-stage-v'+WORLD_VERSION)??0)||0;}catch{}
 const inputBuffer=new InputBuffer();
 const controls=createControls(root,()=>!menuOpen&&!paused&&world?.status==='playing'&&(mode==='solo'||(mode==='online'&&connected&&performance.now()-lastStateAt<1500)),{haptics:()=>preferences.haptics,onChange:input=>inputBuffer.sample(input,performance.now()),onReset:()=>{inputBuffer.reset();if(mode==='solo'&&world){const p=world.players.find(p=>p.id===me);if(p)p.pendingDir=-1;}soloPrevious=null;lastInput=null;prediction.reset();localShot=null;fireHeld=false;if(mode==='online'&&connected)sendControl(NEUTRAL,performance.now(),true);}});
 const status=s=>$('status').textContent=s;
 const send=msg=>sendRoomMessage(socket,msg);
 function sendControl(input,now,reset=false){
  const changed=reset||!lastInput||input.dir!==lastInput.dir||input.fire!==lastInput.fire,seq=changed?inputSeq+1:inputSeq;
  if(send({type:'input',round,...input,...(reset?{reset:true}:{}),...(networkReady?{seq}:{})})){inputSeq=seq;lastInput={...input};sendAt=now;if(networkReady)prediction.sentInput(seq,now);return true;}return false;
 }
 function resetNetwork(){decoded=null;networkReady=false;inputSeq=0;resyncAt=pingAt=-Infinity;pendingPing=null;sendAt=-Infinity;lastInput=null;prediction.reset();prediction.corrections=0;net.reset();localShot=null;fireHeld=false;confirmedShot=-Infinity;suppressed.clear();}
 $('net-debug').onclick=()=>{debug=!debug;$('net-debug').setAttribute('aria-pressed',String(debug));$('net-stats').hidden=!debug||mode!=='online';if(!menuOpen&&world)canvas.focus({preventScroll:true});};
 function savePreferences(){try{localStorage.setItem('tank-preferences',JSON.stringify(preferences));}catch{}}
 function syncPreferences(){for(const [id,value] of [['sound',preferences.sound],['haptics',preferences.haptics],['handed',preferences.leftHanded]]){const b=$(id);b.setAttribute('aria-pressed',String(value));b.textContent=(id==='handed'?'LEFT-HANDED':id.toUpperCase())+(value?' ON':' OFF');}root.toggleAttribute('data-left-handed',preferences.leftHanded);}
 const storeKey=()=>`tank-room-${room}`;
 function readKey(){try{return sessionStorage.getItem(storeKey())??'';}catch{return '';}}
 function saveKey(){try{sessionStorage.setItem(storeKey(),key);}catch{}}
 function renderUI(){
  const playing=!!world&&world.status!=='over';$('net-debug').hidden=mode!=='online';$('net-stats').hidden=!debug||mode!=='online';root.toggleAttribute('data-playing',playing);root.toggleAttribute('data-battlefield',!!world);root.toggleAttribute('data-game-over',world?.status==='over');root.toggleAttribute('data-menu-open',menuOpen);
  $('games-home').hidden=!!world;const settings=$('settings'),slot=world?$('settings-slot'):$('settings-home');if(settings.parentElement!==slot)slot.append(settings);
  $('leave').textContent=mode==='online'?'LEAVE ROOM':'TANK MENU';$('restart').hidden=mode!=='solo'||!playing;
  $('best').textContent=`SOLO BEST ${high} · STAGE ${bestStage}`;$('menu').hidden=mode!=='menu';$('room-panel').hidden=mode!=='online'||!!world;$('game').hidden=!world;$('leave').hidden=mode==='menu';$('touch-controls').hidden=!playing;
  const over=world?.status==='over',replay=replayAvailability(mode,over,connected,host,me,players.filter(p=>p.online).length);
  $('game-over').hidden=!over;$('replay').hidden=!replay.visible;$('replay').disabled=!replay.enabled;$('replay-status').hidden=!replay.message;$('replay-status').textContent=replay.message;$('over-menu').textContent=mode==='online'?'LEAVE ROOM':'TANK MENU';
  if(over)$('final-score').textContent=(world.defeat?world.defeat+' · ':'')+`STAGE ${world.stage} · SCORE ${world.score}`+(mode==='solo'?` · BEST ${Math.max(high,world.score)}`:'');
  $('start').hidden=mode!=='online'||!connected||host!==me||!!world&&world.status!=='over';$('start').disabled=players.filter(p=>p.online).length<2;
  $('room-code').textContent=room?'ROOM '+room:'';const crewKey=JSON.stringify([players,me,host]);if($('crew').dataset.key!==crewKey){$('crew').dataset.key=crewKey;$('crew').replaceChildren(...players.map(p=>{const li=document.createElement('li');li.textContent=p.name+(p.id===me?' (you)':'')+(p.id===host?' · host':'')+(p.online?'':' · offline');return li;}));}
  $('pause').hidden=!playing;$('pause').textContent=menuOpen?'RESUME':mode==='solo'?'PAUSE':'MENU';$('pause').setAttribute('aria-pressed',String(menuOpen));
  $('fullscreen').hidden=!world||!document.fullscreenEnabled||!root.requestFullscreen;$('fullscreen').textContent=document.fullscreenElement===root?'EXIT FULL':'FULLSCREEN';$('fullscreen').setAttribute('aria-pressed',String(document.fullscreenElement===root));
  $('pause-panel').hidden=!playing||!menuOpen;$('pause-title').textContent=mode==='solo'?'PAUSED':'LOCAL MENU';$('pause-text').textContent=mode==='solo'?'The battle is paused.':'The room keeps playing.';
  $('create').disabled=creating||!backend;$('join').disabled=creating||!backend;$('solo').disabled=creating;
 }
 function hud(){if(!world)return;const g=world;$('stage').textContent=`STAGE ${g.stage}`;$('objective').textContent=g.rules.objective==='elimination'?`ENEMIES ${Math.max(0,g.rules.total-g.killed)}`:`ENEMY HQ ${g.bases.filter(b=>b.team==='enemy'&&b.hp>0).length}`;if(mode==='solo'&&g.stage>bestStage){bestStage=g.stage;try{localStorage.setItem('tank-stage-v'+WORLD_VERSION,String(bestStage));}catch{}}$('hq').textContent=`HQ ${g.bases[0].hp}/${g.bases[0].maxHP??g.bases[0].hp}`;$('hq').toggleAttribute('data-critical',g.bases[0].hp===1);$('score').textContent=`SCORE ${g.score}`;$('score').title=`Solo best ${high} · Stage ${bestStage}`;
  const own=g.players.find(p=>p.id===me),buffs=[own?.dead&&own.lives>0?`RESPAWN ${Math.max(0,Math.ceil(own.respawn))}s`:'',own?.shield>0&&!own.dead?`SHIELD ${Math.ceil(own.shield)}s`:'',g.freeze>0?`FREEZE ${Math.ceil(g.freeze)}s`:''].filter(Boolean);$('buffs').hidden=!buffs.length;$('buffs').textContent=buffs.join(' · ');$('pressure').hidden=g.rules.objective!=='siege'||!(g.pressure>0||own?.camp?.active);$('pressure').textContent=`PRESSURE ${g.pressure??0}/4${own?.camp?.active?' · REPOSITION':''}`;
  const statsKey=JSON.stringify(g.players.map(p=>[p.id,p.seat,p.lives,p.level,me]));if($('stats').dataset.key!==statsKey){$('stats').dataset.key=statsKey;$('stats').replaceChildren(...g.players.map(p=>{const n=document.createElement('span');n.style.color=COLORS[p.seat];n.textContent=`P${p.seat+1}${p.id===me?' YOU':''} · ×${p.lives} · ${p.level+1}★`;return n;}));}
  if(g.status==='over'&&mode==='solo'&&g.score>high){high=g.score;try{localStorage.setItem('tank-high-v'+WORLD_VERSION,String(high));}catch{}}
  if(g.status==='over'&&mode==='solo')$('score').textContent+=` · BEST ${high}`;
  if(g.status==='over'&&root.hasAttribute('data-playing')){paused=menuOpen=false;controls.reset();renderUI();}
 }
 function sound(e){
  if(!preferences.sound||!audio||document.hidden||['mud','spawn'].includes(e.type))return;
  try{
   const o=audio.createOscillator(),gain=audio.createGain(),now=audio.currentTime;
   const level=e.level??0,flash=e.type==='flash';
   const [start,end,duration,wave]=e.type==='upgrade'||e.type==='bonus'?[420,960,.20,'triangle']:
    flash?[[230,105,.075,'square'],[480,145,.085,'triangle'],[330,125,.065,'square'],[125,35,.18,'sawtooth']][level]??[220,85,.09,'square']:
    e.type==='pickup'?[[420,960,.16,'triangle'],[350,700,.12,'sine'],[250,650,.18,'triangle'],[720,350,.18,'sine'],[160,45,.20,'sawtooth'],[330,490,.13,'square']][e.kind]??[440,660,.12,'triangle']:
    e.type==='hq-blast'?[70,25,.34,'sawtooth']:e.type==='hq-hit'&&e.critical?[760,180,.27,'square']:e.type==='hq-hit'?[380,90,.12,'triangle']:e.type==='blast'?[95,35,.22,'sawtooth']:e.type==='metal'||e.type==='spark'?[720,220,.075,'triangle']:[360,75,.09,'square'];
   o.type=wave;o.frequency.setValueAtTime(start,now);o.frequency.exponentialRampToValueAtTime(end,now+duration);
   gain.gain.setValueAtTime(.025,now);gain.gain.exponentialRampToValueAtTime(.001,now+duration+.02);o.connect(gain).connect(audio.destination);o.start();o.stop(now+duration+.03);
  }catch{}
 }
 async function unlockAudio(){if(!preferences.sound)return;try{audio??=new AudioContext();if(audio.state!=='running')await audio.resume();}catch{/* User can retry with a gesture. */}}
 $('sound').onclick=()=>{preferences.sound=!preferences.sound;savePreferences();syncPreferences();unlockAudio();if(world&&!menuOpen)canvas.focus({preventScroll:true});};
 $('haptics').onclick=()=>{preferences.haptics=!preferences.haptics;savePreferences();syncPreferences();};
 $('handed').onclick=()=>{controls.reset();preferences.leftHanded=!preferences.leftHanded;savePreferences();syncPreferences();};
 root.addEventListener('pointerdown',unlockAudio);
 root.addEventListener('keydown',unlockAudio);
 function setMenu(open){if(!world||world.status==='over')return;menuOpen=open;paused=open&&mode==='solo';acc=0;controls.reset();renderUI();if(!open)canvas.focus({preventScroll:true});}
 $('pause').onclick=()=>setMenu(!menuOpen);$('resume').onclick=()=>setMenu(false);
 window.addEventListener('keydown',e=>{if(e.code==='Escape'&&world&&world.status!=='over'&&!e.repeat&&!document.fullscreenElement){e.preventDefault();setMenu(!menuOpen);}});
 function background(){if(mode==='solo'&&world&&world.status!=='over')setMenu(true);}
 window.addEventListener('blur',background);document.addEventListener('visibilitychange',()=>{if(document.hidden)background();});
 $('fullscreen').onclick=async()=>{controls.reset();try{if(document.fullscreenElement===root)await document.exitFullscreen();else await root.requestFullscreen();}catch{status('Fullscreen unavailable on this device.');}renderUI();if(!menuOpen)canvas.focus({preventScroll:true});};
 document.addEventListener('fullscreenchange',()=>{controls.reset();renderUI();});
 function announce(now){const a=stageAnnouncement(world,now<announcementUntil);const el=$('announcement');el.hidden=!a||menuOpen;if(a){$('announcement-title').textContent=a.title;$('announcement-text').textContent=a.text;}const results=$('stage-results'),summary=world?.status==='clear'?world.summary:null;results.hidden=!summary;if(summary){const key=JSON.stringify(summary);if(results.dataset.key!==key){results.dataset.key=key;results.replaceChildren(...stageResultRows(summary).map(([label,value])=>{const row=document.createElement('div'),name=document.createElement('span'),num=document.createElement('b');name.textContent=label;num.textContent=String(value);row.append(name,num);return row;}));}}}
 function updateConnection(now){const el=$('connection');el.hidden=mode!=='online';const result=connectionStatus({connected,joined,error:connectionError,hasWorld:!!world&&world.status!=='over',age:now-lastStateAt});if(result==='SYNC DELAY'&&!stale){stale=true;controls.reset();}else if(result!=='SYNC DELAY')stale=false;const label=result==='LIVE'&&net.rtt!==null?`LIVE ${Math.round(net.rtt)}ms`:result;if(el.textContent!==label)el.textContent=label;el.toggleAttribute('data-live',result==='LIVE');}
 function effects(){
  for(const e of world?.effects??[])if(e.id>seenEffect){seenEffect=e.id;
   if(mode==='online'&&e.type==='flash'&&e.owner===me&&localShot&&!localShot.confirmed&&performance.now()-localShot.at<600){suppressed.add(e.id);confirmedShot=world.players.find(p=>p.id===me)?.shotTick??-Infinity;localShot.confirmed=true;}else sound(e);
  }
  for(const id of suppressed)if(!world?.effects.some(e=>e.id===id))suppressed.delete(id);
 }
 function localFire(input,now){
  const t=world?.players.find(p=>p.id===me);
  if(input.fire&&!fireHeld&&t&&!t.dead&&world.status==='playing'&&(t.cool??0)<=0&&world.bullets.filter(b=>b.owner===me).length<(t.level>=2?2:1)&&(!localShot||now-localShot.at>600||localShot.confirmed)){
   localShot={at:now,level:t.level??0,barrel:t.nextBarrel??0,confirmed:false};sound({type:'flash',level:localShot.level});
  }
  fireHeld=input.fire;
 }
 function predictedView(g,local,now){
  const shot=localShot,active=shot&&now-shot.at<100;
  if(local){if(active){local.localRecoil=1+shot.barrel;}else if(local.shotTick===confirmedShot)local.localRecoil=0;}
  let effects=g.effects.filter(e=>!suppressed.has(e.id));
  if(active&&local){const [dx,dy]=DIRS[local.dir],offset=shot.level===2?(shot.barrel===0?-.12:.12):0;effects=[...effects,{id:-1,type:'flash',team:'ally',level:shot.level,dir:local.dir,x:local.x+dx*.39-dy*offset,y:local.y+dy*.39+dx*offset,duration:.35,ttl:.35-(now-shot.at)/1000}];}
  return {...g,effects};
 }
 function setWorld(g,r,acks){
  const old=world,oldRound=round,fresh=r!==round||!world||g?.tick<world.tick,newStage=!!g&&(fresh||world?.stage!==g.stage),changed=fresh||newStage||old?.status!==g?.status;
  if(fresh||newStage){previous=null;if(fresh)seenEffect=0;}else if(g?.tick!==world?.tick)previous=world;
  round=r;world=g;lastStateAt=performance.now();
  if(newStage){announcementUntil=lastStateAt+1800;controls.reset();}else if(stale){controls.reset();}
  if(networkReady&&g){net.state(lastStateAt,g.tick);prediction.receive(g,me,acks?.[me],lastStateAt,net.rtt);}else prediction.reset();
  if(!previous&&g)seenEffect=Math.max(0,...g.effects.map(e=>e.id));effects();
  if(changed||lastStateAt-hudAt>=150){hud();hudAt=lastStateAt;}
  if(changed||oldRound!==round)renderUI();updateConnection(lastStateAt);
 }
 function startSolo(){mode='solo';paused=menuOpen=false;announcementUntil=performance.now()+1800;unlockAudio();me='local:0';world=createWorld([me],crypto.getRandomValues(new Uint32Array(1))[0]);previous=soloPrevious=null;seenEffect=0;acc=0;controls.reset();status('');renderUI();hud();canvas.focus({preventScroll:true});}
 $('solo').onclick=startSolo;$('replay').onclick=()=>{if(world?.status!=='over')return;if(mode==='solo')startSolo();else if(replayAvailability(mode,true,connected,host,me,players.filter(p=>p.online).length).enabled)send({type:'start'});};
 function reset(){epoch++;paused=menuOpen=false;connectionError=false;announcementUntil=0;if(document.fullscreenElement===root)document.exitFullscreen().catch(()=>{});clearTimeout(retry);if(socket){send({type:'leave'});socket.close();socket=null;}controls.reset();resetNetwork();mode='menu';world=previous=soloPrevious=null;lastInput=null;me=host=null;room=token=key='';players=[];joined=connected=false;attempt=0;round=0;creating=false;history.replaceState(null,'',location.pathname);renderUI();status('');}
 function confirmExit(action){const prompt=exitPrompt(mode,world,action);return !prompt||window.confirm(prompt);}
 $('leave').onclick=()=>{if(confirmExit('leave')){reset();$('solo').focus({preventScroll:true});}};
 $('over-menu').onclick=()=>$('leave').click();
 $('restart').onclick=()=>{if(mode==='solo'&&world&&world.status!=='over'&&confirmExit('restart'))startSolo();};
 for(const link of root.querySelectorAll('[data-games-link]'))link.addEventListener('click',event=>{
  if(!isSameTabClick(event))return;
  if(!confirmExit('leave')){event.preventDefault();return;}
  // Use the existing room-leave path before following the native link.
  if(mode!=='menu'||creating)reset();
 });
 function connect(){
  if(!backend)return status('Online backend not configured.');const generation=epoch;const url=roomSocketURL(backend,room);
  const ws=new WebSocket(url);socket=ws;connected=false;connectionError=false;resetNetwork();controls.reset();renderUI();status('Connecting…');
  ws.onopen=()=>{if(ws!==socket)return;send({type:'join',geometry:WORLD_VERSION,network:NET_VERSION,name:$('name').value.trim()||'Player',key,token});};
  ws.onmessage=e=>{if(ws!==socket||generation!==epoch)return;let msg;try{msg=JSON.parse(e.data);net.bytes+=encoder.encode(e.data).length;}catch{return;}
   if(msg.type==='error'){status(msg.error);if(!connected){ws.close(1000,'Join failed');}return;}
   if(msg.type==='identity'){me=msg.you;key=msg.key;saveKey();token='';joined=connected=true;connectionError=false;attempt=0;status('');renderUI();}
   if(msg.type==='pong'){if(pendingPing?.n===msg.n){net.pong(performance.now()-pendingPing.at);pendingPing=null;}return;}
   if(msg.type==='state'||msg.type==='delta'){
    const now=performance.now(),state=decodeState(msg,decoded);
    if(!state){if(now-resyncAt>500){resyncAt=now;send({type:'resync'});}return;}
    if(state.geometry!==WORLD_VERSION||(state.world&&!compatibleWorld(state.world))){status('Game version mismatch. Reload after the Worker and site are updated.');joined=false;ws.close(1008,'Game version mismatch. Reload.');return;}
    // A restarted Durable Object may begin a new full-frame sequence.
    if(state.network===NET_VERSION&&decoded?.seq>state.seq){prediction.reset();net.reset();localShot=null;suppressed.clear();confirmedShot=-Infinity;lastInput=null;}
    const starting=!!state.world&&(!world||round!==state.round),crewChanged=host!==state.host||JSON.stringify(players)!==JSON.stringify(state.players);
    networkReady=state.network===NET_VERSION;decoded=state;host=state.host;players=state.players;setWorld(state.world,state.round,state.acks);
    if(starting){paused=menuOpen=false;renderUI();canvas.focus({preventScroll:true});}else if(crewChanged)renderUI();
   }
  };
  ws.onclose=e=>{if(ws!==socket||generation!==epoch)return;connected=false;controls.reset();renderUI();if(joined&&![1000,1001,1008].includes(e.code)&&attempt<8){status('Connection lost · reconnecting…');retry=setTimeout(connect,Math.min(8000,750*2**attempt++));}else {connectionError=true;status(e.reason||'Disconnected. Leave and rejoin with the room code.');}};
  ws.onerror=()=>{if(ws===socket)status('Room connection failed.');};
 }
 function enter(code,hostToken=''){mode='online';room=code;token=hostToken;key=readKey();history.replaceState(null,'',location.pathname+'?room='+code);connect();}
 $('create').onclick=async()=>{if(creating||!backend)return;creating=true;renderUI();const generation=epoch;try{const res=await fetch(backend+'/tank/rooms',{method:'POST'});if(!res.ok)throw Error('Room unavailable ('+res.status+').');const {room,token}=await res.json();if(generation===epoch)enter(room,token);}catch(e){status(e.message);}finally{creating=false;renderUI();}};
 $('join').onclick=()=>{const code=$('code').value.trim();if(!/^\d{6}$/.test(code))return status('Enter a six-digit room code.');enter(code);};
 $('invite').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);status('Invite copied.');}catch{status('Copy the room URL from the address bar.');}};
 $('start').onclick=()=>send({type:'start'});
 const invited=new URLSearchParams(location.search).get('room');if(/^\d{6}$/.test(invited??''))$('code').value=invited;
 if(!backend)status('Online rooms not configured. Solo play is available.');
 function frame(now){const delta=Math.min(.15,(now-last)/1000);last=now;let input=controls.read();inputBuffer.sample(input,now);
  if(world&&mode==='solo'&&world.status!=='over'&&!paused&&!document.hidden){acc+=delta;while(acc>=DT){const stage=world.stage;soloPrevious={stage,players:world.players.map(p=>({id:p.id,x:p.x,y:p.y,dead:p.dead})),enemies:world.enemies.map(p=>({id:p.id,x:p.x,y:p.y,dead:p.dead})),bullets:world.bullets.map(b=>({id:b.id,x:b.x,y:b.y}))};step(world,{[me]:inputBuffer.take(now)});if(world.stage!==stage){announcementUntil=now+1800;controls.reset();input=NEUTRAL;}effects();acc-=DT;}if(world.status==='over'||now-hudAt>150){hud();hudAt=now;}}
  if(mode==='online'&&connected&&world&&world.status!=='over'){
   input=inputBuffer.peek(now);
   // Send changed controls at the first available frame, with a bounded rate
   // (under the Worker's 40 messages/s ceiling); heartbeat refreshes the TTL.
   if(networkReady){prediction.record(input,now);if(world.status==='playing'&&!menuOpen&&!document.hidden&&now-lastStateAt<500)localFire(input,now);}
   if(shouldSendInput(input,lastInput,now-sendAt)&&sendControl(input,now))inputBuffer.take(now);
  }
  if(mode==='online'&&connected&&networkReady&&now-pingAt>=1000){const n=++pingSeq;if(send({type:'ping',n})){pendingPing={n,at:now};pingAt=now;}}
  if(mode==='online'&&net.frame(now,prediction.corrections)&&debug)$('net-stats').textContent=net.text();
  if(world){
   // Game-over stops the authoritative simulation. Finish only the cosmetic
   // explosion locally, without changing the checkpoint or advancing gameplay.
   if(world.status==='over')overAt??=now;else overAt=null;
   const age=overAt===null?0:Math.max(0,(now-overAt)/1000);
   let view=age>0?{...world,tick:world.tick+Math.floor(age/DT),effects:world.effects.map(e=>({...e,ttl:e.ttl-age})).filter(e=>e.ttl>0),wrecks:(world.wrecks??[]).map(w=>({...w,ttl:w.ttl-age})).filter(w=>w.ttl>0)}:world;
   let local=mode==='online'&&networkReady?prediction.view(now,connected&&!menuOpen&&!document.hidden):null;
   if(mode==='online'&&networkReady)view=predictedView(view,local,now);
   draw(canvas,view,me,mode==='online'?previous:(!paused&&world.status==='playing'?soloPrevious:null),mode==='online'?Math.min(1,(now-lastStateAt)/net.interpolation()):Math.min(1,acc/DT),reducedMotion.matches,local);announce(now);updateConnection(now);
  }else overAt=null;requestAnimationFrame(frame);
 }
 syncPreferences();renderUI();requestAnimationFrame(frame);
}
