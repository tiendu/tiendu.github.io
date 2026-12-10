import { canEscape, occupancy, normalizeSeed, displaySeed, difficultyForSeed, isImmediate, isTutorial, TUTORIAL, PENALTY, DIFFICULTIES } from '../puzzle-v8.mjs';
import { createPuzzleBuffer } from './puzzle-buffer.mjs';
import { createGameState } from './state.mjs';
import { readSession, writeSession, validSave, addClear, LEVELS } from './session.mjs';
export { validSave } from './session.mjs';
import { segment, roundedPath, sweep, readyJobs, collisionTravel, shotEffect, collisionTiming, collisionPose, exitTravel, exitInk } from '../motion.mjs';
const NS='http://www.w3.org/2000/svg', PROGRESS='unarrow:u2:tutorial', BEST='unarrow:u2:best', SOUND='unarrow:v3:sound';
function read(k,f){try{return JSON.parse(localStorage.getItem(k))??f;}catch{return f;}}
function write(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{/* unavailable */}}
function record(){const r=read(BEST,{});return r&&typeof r==='object'&&!Array.isArray(r)?r:{};}
export function time(ms){const cs=Math.floor(Math.max(0,ms)/10);return `${String(Math.floor(cs/6000)).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`;}
function svg(tag,attrs={}){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;}
function shape(g,cells,[dx,dy],squash=0,stableHit=false){
  const [x,y]=cells.at(-1),tip=[x+dx*.25,y+dy*.25],back=[x+dx*(-.21+.23*squash),y+dy*(-.21+.23*squash)],wing=.27+.035*squash;
  const path=roundedPath([...cells,tip],.19);
  g.querySelector('.shaft').setAttribute('d',path);if(!stableHit)g.querySelector('.hit').setAttribute('d',roundedPath(cells,.19));
  g.querySelector('.head').setAttribute('d',`M${back[0]-dy*wing} ${back[1]+dx*wing} L${tip.join(' ')} L${back[0]+dy*wing} ${back[1]-dx*wing}`);
}
function feedback(g,{d,opacity}={d:'',opacity:0},selector='.unarrow-speed'){const marks=g.querySelector(selector);marks.setAttribute('d',d);marks.setAttribute('opacity',String(opacity));}
function pulse(g,ms){const p=Math.max(0,Math.min(1,ms/180));g.setAttribute('style',`--ink-pulse: ${1+.27*Math.sin(Math.PI*p)}`);}
function clearFeedback(g){feedback(g);feedback(g,undefined,'.unarrow-exit-ink');g.removeAttribute('style');}
export function mountUnarrow(){
  const root=document.querySelector('[data-unarrow]');if(!root||root.dataset.mounted)return;root.dataset.mounted='true';
  const $=name=>root.querySelector(`[data-${name}]`),board=$('board'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const buffer=createPuzzleBuffer(),session=readSession();
  let puzzle,active=[],errors=0,elapsedMs=0,runningSince=null,cleared=false,better=false,epoch=0,request=0,timer=0,lastCheckpoint=0,scoreText='',queue=[],running=new Map(),bumps=new Map(),sound=read(SOUND,false)===true,audio;
  const tutorial=()=>!!puzzle&&isTutorial(puzzle.seed),elapsed=()=>tutorial()?0:elapsedMs+(runningSince===null?0:Math.max(0,performance.now()-runningSince)),score=()=>elapsed()+(tutorial()?0:errors*PENALTY);
  function showState(state){
    root.dataset.state=state;const menu=state==='menu',loading=state==='loading';
    $('menu').hidden=!menu;$('game').hidden=menu;$('games-link').hidden=!menu;$('menu-back').hidden=menu;
    $('ready').hidden=state!=='ready';$('paused').hidden=state!=='paused';$('result').hidden=state!=='result';$('loading-panel').hidden=!loading;
    $('pause').hidden=state!=='playing'||cleared;board.inert=state!=='playing'||cleared;board.style.visibility=state==='playing'?'':'hidden';
    if(loading){$('mode').textContent='LOADING';$('tutorial-mark').hidden=true;root.dataset.loading='true';root.setAttribute('aria-busy','true');if(!reduce.matches)$('coil-motion').beginElement?.();}
    else{delete root.dataset.loading;root.removeAttribute('aria-busy');$('coil-motion').endElement?.();}
    for(const k of ['restart','new','copy','share'])$(k).disabled=loading;
    if(menu){$('mode').textContent='MENU';$('tutorial-mark').hidden=true;}
  }
  const machine=createGameState(showState),state=()=>machine.current;
  const status=s=>{$(state()==='menu'?'menu-status':'status').textContent=s;};
  function updateProgress(){const progress=$('progress'),total=puzzle.arrows.length;progress.max=total;progress.value=total-active.length;}
  function update(){$('time').textContent=tutorial()?'—':time(score());$('left').textContent=String(active.length);$('errors').textContent=String(errors);}
  function stop(){clearInterval(timer);timer=0;if(runningSince!==null){elapsedMs=elapsed();runningSince=null;}}
  function save(){if(tutorial()||cleared||state()!=='playing')return;session.round={seed:puzzle.seed,left:active.map(a=>a.id),errors,elapsedMs:elapsed()};writeSession(session);lastCheckpoint=performance.now();}
  function begin(){if(document.hidden)return false;machine.go('playing');if(!tutorial()){runningSince=performance.now();save();timer=setInterval(()=>{update();if(performance.now()-lastCheckpoint>=1000)save();},50);buffer.fill();}return true;}
  function link(){const u=new URL(location.href);u.pathname='/games/tangle/';u.search='';u.hash='';u.searchParams.set('seed',puzzle.seed);return u.href;}
  async function copy(text){try{await navigator.clipboard.writeText(text);status('Copied.');}catch{window.prompt('Copy this:',text);}}
  async function share(text,url){if(navigator.share){try{await navigator.share({title:'Tangle',text,...(url?{url}:{})});return;}catch(e){if(e.name==='AbortError')return;}}await copy(url?`${text}\n${url}`:text);}
  function beep(bad){if(bad)try{navigator.vibrate?.(20);}catch{}if(!sound)return;try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{});const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;o.frequency.value=bad?140:600;g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.065);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.07);}catch{}}
  function soundLabel(){$('sound').textContent=`Sound: ${sound?'on':'off'}`;$('sound').setAttribute('aria-pressed',String(sound));}
  function updateStats(){for(const d of LEVELS){const s=session.stats[d];$('stat-'+d).textContent=`${s.clears} clears · ${s.perfect} perfect · Best ${s.fastest===null?'—':time(s.fastest)} · Avg ${s.clears?time(s.total/s.clears):'—'}`;}$('stat-legacy-row').hidden=!session.stats.legacy.clears;}
  function updateMenu(){const r=session.round;$('resume').hidden=!r;if(r){const d=difficultyForSeed(r.seed),total=DIFFICULTIES[d]?.count;$('resume-meta').textContent=`${d?d[0].toUpperCase()+d.slice(1):'Legacy'} · ${total?`${total-r.left.length}/${total} cleared`:`${r.left.length} left`} · ${time(r.elapsedMs+r.errors*PENALTY)}`;}updateStats();}
  function updateRecord(){const r=record()[puzzle.seed];$('record').textContent=!tutorial()&&Number.isFinite(r)?`Best ${time(r)}`:'';}
  function render(){board.replaceChildren();board.setAttribute('viewBox',`-.48 -.48 ${puzzle.size-.04} ${puzzle.size-.04}`);if(puzzle.difficulty)root.dataset.difficulty=puzzle.difficulty;else delete root.dataset.difficulty;root.dataset.version=puzzle.seed.startsWith('U8-')?'8':puzzle.seed.startsWith('U7-')?'7':puzzle.seed.startsWith('U6-')?'6':'legacy';
    for(const a of active){const g=svg('g',{class:'unarrow-arrow',tabindex:'0',role:'button','aria-label':`Arrow ${a.id+1}, points ${a.direction[0]===1?'right':a.direction[0]===-1?'left':a.direction[1]===1?'down':'up'}`});g.append(svg('path',{class:'hit'}),svg('path',{class:'shaft'}),svg('path',{class:'head'}),svg('path',{class:'unarrow-speed','aria-hidden':'true'}),svg('path',{class:'unarrow-exit-ink','aria-hidden':'true'}));shape(g,a.cells,a.direction);g.addEventListener('click',()=>fire(a,g));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)fire(a,g);}});board.append(g);}
  }
  function commitClear(){
    if(cleared)return;stop();cleared=true;board.inert=true;$('pause').hidden=true;
    if(tutorial()){write(PROGRESS,5);return;}
    const result=score(),r=record(),prev=r[puzzle.seed];better=!Number.isFinite(prev)||result<prev;
    if(better){delete r[puzzle.seed];r[puzzle.seed]=result;const keys=Object.keys(r);for(const k of keys.slice(0,Math.max(0,keys.length-250)))delete r[k];write(BEST,r);}
    addClear(session,puzzle.seed,result,errors);
  }
  function complete(){
    if(state()!=='playing')return;commitClear();update();updateProgress();
    const result=score(),tut=tutorial();$('final').textContent=tut?'Ready to play.':time(result);$('result-heading').textContent=tut?'You got it!':'Untangled!';$('result-meta').textContent=tut?'Choose a difficulty from the menu.':'';$('result-meta').hidden=!tut;$('result-stats').hidden=tut;$('result-arrows').textContent=String(puzzle.arrows.length);$('result-errors').textContent=String(errors);$('result-penalty').textContent=`+${errors*PENALTY/1000}s`;$('reaction').textContent=tut?'':errors===0?'Smooth operator.':'Not a knot left.';
    $('next').textContent=tut?'Choose difficulty →':'Next tangle →';$('share-result').hidden=tut;
    $('best').textContent=tut?'Tutorial complete.':better?'Personal best. Look at you.':`Best: ${time(record()[puzzle.seed]??result)}`;
    scoreText=`TANGLE #${displaySeed(puzzle.seed)}\n${time(result)} · ${puzzle.arrows.length} arrows · ${errors} mistakes`;
    updateRecord();updateStats();status('');$('result').dataset.fresh='true';machine.go('result');$('result-heading').focus({preventScroll:true});
  }
  function drain(){
    const ready=readyJobs(queue,[...running.values()].map(j=>j.sweep));
    for(const job of ready){if(!queue.includes(job))continue;queue=queue.filter(j=>j!==job);running.set(job.a.id,job);const {a,g}=job,token=epoch,t=performance.now(),travel=exitTravel(a,puzzle.size),duration=reduce.matches?0:Math.min(480,235+(puzzle.size+a.cells.length+1)*8);
      function frame(now){if(token!==epoch)return;const p=duration&&!reduce.matches?Math.min(1,(now-t)/duration):1,q=Math.min(1,p/.78);const cells=segment(a,travel*(q*q*(.55+.45*q)));shape(g,cells,a.direction);
        if(!reduce.matches)pulse(g,now-t);feedback(g,reduce.matches?undefined:shotEffect(a,cells,q));feedback(g,reduce.matches?undefined:exitInk(a,puzzle.size,(p-.72)/.28,job.last),'.unarrow-exit-ink');if(p<1)requestAnimationFrame(frame);else{g.remove();running.delete(a.id);drain();if(!active.length&&!queue.length&&!running.size)complete();}}
      if(duration)requestAnimationFrame(frame);else frame(t);
    }
  }
  // Reset return animations before launching a successful shot, so a
  // returning arrow cannot cross a concurrently departing arrow.
  function cancelBumps(){for(const {a,g,label} of bumps.values()){shape(g,a.cells,a.direction);clearFeedback(g);g.classList.remove('is-blocked');label?.remove();}bumps.clear();}
  function bump(a,g){
    cancelBumps();
    const token=epoch,t=performance.now(),[x,y]=a.cells.at(-1),[dx,dy]=a.direction;
    const reserved=[...running.values(),...queue].map(j=>j.sweep);
    const travel=collisionTravel(a,occupancy(active,puzzle.size),puzzle.size,reserved);
    const duration=reduce.matches?0:collisionTiming(travel).total;
    const label=tutorial()?null:svg('text',{class:'unarrow-penalty',x:Math.max(.25,Math.min(puzzle.size-1.25,x+dx*travel)),y:Math.max(.55,Math.min(puzzle.size-1.1,y+dy*travel-.40)),'aria-hidden':'true'});
    if(label){label.textContent='+3s';board.append(label);}
    const job={a,g,label};bumps.set(a.id,job);g.classList.add('is-blocked');
    function frame(now){if(token!==epoch||bumps.get(a.id)!==job)return;
      const ms=Math.max(0,now-t),motion=duration&&!reduce.matches;
      const pose=collisionPose(a,travel,motion?ms:collisionTiming(travel).total);
      shape(g,pose.cells,a.direction,pose.squash,true);
      if(motion)pulse(g,ms);feedback(g,motion?pose.impact:undefined);
      if(label&&motion){const q=Math.min(1,ms/Math.max(520,duration+80));label.setAttribute('transform',`translate(0 ${-.65*q})`);label.setAttribute('opacity',String(Math.min(1,(1-q)*3)));}
      if(!pose.done){requestAnimationFrame(frame);return;}
      shape(g,a.cells,a.direction);clearFeedback(g);g.classList.remove('is-blocked');
      if(label&&ms<Math.max(520,duration+80)){requestAnimationFrame(frame);return;}
      label?.remove();bumps.delete(a.id);
    }requestAnimationFrame(frame);
  }
  function fire(a,g){if(state()!=='playing'||cleared||!active.includes(a))return;
    if(!canEscape(a,occupancy(active,puzzle.size),puzzle.size)){errors++;beep(true);update();save();status(tutorial()?'Blocked. Clear the arrow in front first.':'Bonk! +3 seconds.');bump(a,g);return;}
    beep(false);cancelBumps();shape(g,a.cells,a.direction);g.classList.remove('is-blocked');const keyboard=document.activeElement===g;active=active.filter(x=>x!==a);g.classList.add('is-exiting');g.removeAttribute('tabindex');g.setAttribute('aria-hidden','true');if(keyboard)board.querySelector('.unarrow-arrow:not(.is-exiting)')?.focus({preventScroll:true});queue.push({a,g,sweep:sweep(a,puzzle.size),last:active.length===0});if(!active.length)commitClear();else save();update();updateProgress();status(tutorial()?'Tap any arrow with a clear path.':'');drain();
  }
  function clearMotion(){epoch++;queue=[];running.clear();bumps.clear();}
  function leavePlaying(){if(state()==='playing'){stop();save();}clearMotion();}
  function menu(message=''){
    request++;buffer.cancel();leavePlaying();machine.go('menu');puzzle=null;delete root.dataset.difficulty;delete root.dataset.version;board.replaceChildren();updateMenu();$('how').open=!(Number(read(PROGRESS,0))>0);status(message);
    ($('resume').hidden?$('level-easy'):$('resume')).focus({preventScroll:true});
  }
  function reset(saved=null){
    clearMotion();stop();active=saved?puzzle.arrows.filter(a=>saved.left.includes(a.id)):puzzle.arrows.slice();errors=saved?.errors??0;elapsedMs=saved?.elapsedMs??0;runningSince=null;cleared=false;better=false;scoreText='';delete $('result').dataset.fresh;render();update();updateProgress();
    $('ready-meta').textContent=`${puzzle.difficulty?puzzle.difficulty[0].toUpperCase()+puzzle.difficulty.slice(1):'Legacy'} · ${puzzle.size} × ${puzzle.size} · ${puzzle.arrows.length} arrows`;
    if(tutorial()||saved){if(!begin()){machine.go('ready');buffer.cancel();}else if(tutorial())buffer.cancel();}
    else {machine.go('ready');buffer.cancel();}
    $('replace-note').hidden=!session.round||!!saved||tutorial();
    status(tutorial()?'Tap an arrow. Clear the way in front of its tip.':'Each blocked shot adds 3 seconds.');
    if(state()==='ready')$('start').focus({preventScroll:true});else board.querySelector('.unarrow-arrow')?.focus({preventScroll:true});
  }
  function load(raw,resume=false){
    const seed=normalizeSeed(raw);if(!seed){status('Invalid puzzle code or link.');return;}
    // Preserve a previously committed save until Start on the replacement board.
    leavePlaying();const token=++request;buffer.setDifficulty(difficultyForSeed(seed)??'hard');machine.go('loading');status('Making a mess…');$('menu-back').focus({preventScroll:true});
    buffer.load(seed,p=>{
      if(token!==request||state()!=='loading')return;
      const saved=resume?session.round:null;
      if(resume&&!validSave(saved,p)){session.round=null;writeSession(session);menu('Saved round is invalid. Choose a new puzzle.');return;}
      puzzle=p;$('seed').textContent=displaySeed(seed);$('seed-input').value=displaySeed(seed);$('mode').textContent=tutorial()?'TUTORIAL':puzzle.difficulty?puzzle.difficulty.toUpperCase():'TIME TRIAL';$('skip').hidden=!tutorial();$('tutorial-mark').hidden=!tutorial();updateRecord();reset(saved);
    },()=>{if(token===request&&state()==='loading'){menu(typeof Worker==='undefined'&&!isImmediate(seed)?'This browser cannot generate this seed without Web Workers. Choose a difficulty for a ready-made puzzle.':'Could not prepare puzzle. Try again or open another code.');$('seed-input').value=displaySeed(seed);$('open-panel').open=true;$('seed-input').focus({preventScroll:true});}});
  }
  function next(d=difficultyForSeed(puzzle?.seed)??'hard'){const exclude=puzzle?.seed??session.round?.seed;buffer.setDifficulty(d);load(buffer.next(exclude));}
  function skip(){write(PROGRESS,5);menu();}
  function pause(){if(state()!=='playing')return;if(cleared){clearMotion();complete();return;}stop();save();clearMotion();render();buffer.cancel();machine.go('paused');update();$('continue').focus({preventScroll:true});}
  function start(){if(state()!=='ready'&&state()!=='paused')return;if(!begin())return;update();board.querySelector('.unarrow-arrow')?.focus({preventScroll:true});}
  $('start').onclick=start;$('continue').onclick=start;$('pause').onclick=pause;$('menu-back').onclick=()=>menu();
  $('resume').onclick=()=>{if(state()==='menu'&&session.round)load(session.round.seed,true);};
  for(const d of Object.keys(DIFFICULTIES))$('level-'+d).onclick=()=>{if(state()==='menu')next(d);};
  $('restart').onclick=()=>{if(state()==='ready'||state()==='playing'||state()==='paused'){leavePlaying();machine.go('ready');reset();}};
  $('replay').onclick=()=>{if(state()==='result')reset();};$('new').onclick=()=>{if(state()==='playing'||state()==='ready'||state()==='paused')tutorial()?skip():next();};$('tutorial').onclick=()=>{if(state()==='menu')load(TUTORIAL);};$('skip').onclick=skip;$('next').onclick=()=>{if(state()==='result')tutorial()?menu():next();};
  $('copy').onclick=()=>{if(!puzzle||state()==='loading')return;if(state()==='playing')pause();return copy(displaySeed(puzzle.seed));};$('share').onclick=()=>{if(!puzzle||state()==='loading')return;if(state()==='playing')pause();return share(`TANGLE #${displaySeed(puzzle.seed)}`,link());};$('share-result').onclick=()=>state()==='result'&&share(scoreText,link());
  $('seed-form').onsubmit=e=>{e.preventDefault();if(state()==='menu')load($('seed-input').value);};
  $('sound').onclick=()=>{sound=!sound;write(SOUND,sound);soundLabel();if(sound)beep(false);};soundLabel();
  function background(){if(state()==='playing')pause();else if(state()==='loading')menu('Loading cancelled.');else buffer.cancel();}
  document.addEventListener?.('visibilitychange',()=>{if(document.hidden)background();});globalThis.addEventListener?.('pagehide',background);
  // Consume incoming share links once. Locally chosen boards never put their
  // seed in the address bar, so refresh always returns to the explicit menu.
  const url=new URL(location.href),supplied=url.searchParams.get('seed');
  if(supplied!==null){url.searchParams.delete('seed');history.replaceState(null,'',url.href);}
  menu();if(supplied!==null){const seed=normalizeSeed(supplied);if(seed)load(seed);else{$('seed-input').value=supplied.slice(0,2048);$('open-panel').open=true;status('Invalid puzzle code or link.');}}
}
