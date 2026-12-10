import { canEscape, occupancy, normalizeSeed, displaySeed, difficultyForSeed, isTutorial, TUTORIAL, PENALTY } from '../puzzle-v8.mjs';
import { createPuzzleBuffer } from './puzzle-buffer.mjs';
import { segment, roundedPath, sweep, readyJobs, collisionTravel, shotEffect, collisionTiming, collisionPose, exitTravel, exitInk } from '../motion.mjs';
const NS='http://www.w3.org/2000/svg', PROGRESS='unarrow:u2:tutorial', BEST='unarrow:u2:best', SAVE='unarrow:v3:round', STATS='unarrow:v3:stats', SOUND='unarrow:v3:sound';
function read(k,f){try{return JSON.parse(localStorage.getItem(k))??f;}catch{return f;}}
function write(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{/* unavailable */}}
function record(){const r=read(BEST,{});return r&&typeof r==='object'&&!Array.isArray(r)?r:{};}
function stats(){const s=read(STATS,{});return {clears:Number(s?.clears)||0,total:Number(s?.total)||0,perfect:Number(s?.perfect)||0,fastest:Number.isFinite(s?.fastest)?s.fastest:null,recent:Array.isArray(s?.recent)?s.recent.filter(Number.isFinite).slice(-10):[]};}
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
export function validSave(s,p){return s&&s.seed===p.seed&&Array.isArray(s.left)&&new Set(s.left).size===s.left.length&&s.left.every(id=>p.arrows.some(a=>a.id===id))&&Number.isSafeInteger(s.errors)&&s.errors>=0&&(s.start===null? s.left.length===p.arrows.length&&s.errors===0:Number.isFinite(s.start))&&(s.finish===null||Number.isFinite(s.finish))&&(!s.finish||s.left.length===0)&&(!s.finish||s.start!==null)&&(!s.left.length||s.finish===null);}
export function mountUnarrow(){
  const root=document.querySelector('[data-unarrow]');if(!root||root.dataset.mounted)return;root.dataset.mounted='true';
  const $=name=>root.querySelector(`[data-${name}]`),board=$('board'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const buffer=createPuzzleBuffer();let loading=false;
  let puzzle,active=[],errors=0,start=null,finish=null,lastShot=null,epoch=0,timer=0,scoreText='',queue=[],running=new Map(),bumps=new Map(),sound=read(SOUND,false)===true,audio;
  const tutorial=()=>isTutorial(puzzle.seed),elapsed=()=>tutorial()||start===null?0:Math.max(0,(finish??(!active.length?lastShot:null)??Date.now())-start),score=()=>elapsed()+(tutorial()?0:errors*PENALTY);
  const status=s=>{$('status').textContent=s;};
  function updateProgress(){const progress=$('progress'),total=puzzle.arrows.length;progress.max=total;progress.value=total-active.length;}
  function update(){$('time').textContent=tutorial()?'—':time(score());$('left').textContent=String(active.length);$('errors').textContent=String(errors);}
  function stop(){clearInterval(timer);timer=0;}
  function begin(){if(start!==null)return;start=Date.now();if(!tutorial())timer=setInterval(update,50);}
  function link(){const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('seed',puzzle.seed);return u.href;}
  function save(){write(SAVE,{seed:puzzle.seed,left:active.map(a=>a.id),errors,start,finish,lastShot});}
  async function copy(text){try{await navigator.clipboard.writeText(text);status('Copied.');}catch{window.prompt('Copy this:',text);}}
  async function share(text,url){if(navigator.share){try{await navigator.share({title:'Unarrow',text,...(url?{url}:{})});return;}catch(e){if(e.name==='AbortError')return;}}await copy(url?`${text}\n${url}`:text);}
  function beep(bad){if(bad)try{navigator.vibrate?.(20);}catch{}if(!sound)return;try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{});const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;o.frequency.value=bad?140:600;g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.065);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.07);}catch{}}
  function soundLabel(){$('sound').textContent=`Sound: ${sound?'on':'off'}`;$('sound').setAttribute('aria-pressed',String(sound));}
  function updateStats(){const s=stats();$('stats').textContent=`${s.clears} clears · ${s.perfect} perfect · Fastest ${s.fastest===null?'—':time(s.fastest)} · Average ${s.clears?time(s.total/s.clears):'—'}`;$('recent').textContent=s.recent.length?'Recent: '+s.recent.map(time).join(' · '):'No timed clears yet.';}
  function updateRecord(){const r=record()[puzzle.seed];$('record').textContent=!tutorial()&&Number.isFinite(r)?`Best ${time(r)}`:'';}
  function render(){board.replaceChildren();board.setAttribute('viewBox',`-.48 -.48 ${puzzle.size-.04} ${puzzle.size-.04}`);if(puzzle.difficulty)root.dataset.difficulty=puzzle.difficulty;else delete root.dataset.difficulty;root.dataset.version=puzzle.seed.startsWith('U8-')?'8':puzzle.seed.startsWith('U7-')?'7':puzzle.seed.startsWith('U6-')?'6':'legacy';
    for(const a of active){const g=svg('g',{class:'unarrow-arrow',tabindex:'0',role:'button','aria-label':`Arrow ${a.id+1}, points ${a.direction[0]===1?'right':a.direction[0]===-1?'left':a.direction[1]===1?'down':'up'}`});g.append(svg('path',{class:'hit'}),svg('path',{class:'shaft'}),svg('path',{class:'head'}),svg('path',{class:'unarrow-speed','aria-hidden':'true'}),svg('path',{class:'unarrow-exit-ink','aria-hidden':'true'}));shape(g,a.cells,a.direction);g.addEventListener('click',()=>fire(a,g));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();fire(a,g);}});board.append(g);}
  }
  function showReady(yes){$('ready').hidden=!yes;board.style.visibility=yes?'hidden':'';board.inert=yes||loading;}
  function complete(restored=false,recover=false){
    if(finish!==null&&!restored&&!recover)return;finish??=lastShot??Date.now();stop();update();updateProgress();showReady(false);
    const result=score(),tut=tutorial();$('final').textContent=tut?'Ready to play.':time(result);$('result-heading').textContent=tut?'You got it!':'Untangled!';$('result-meta').textContent=tut?'Clear the next board against the clock.':'';$('result-meta').hidden=!tut;$('result-stats').hidden=tut;$('result-arrows').textContent=String(puzzle.arrows.length);$('result-errors').textContent=String(errors);$('result-penalty').textContent=`+${errors*PENALTY/1000}s`;$('reaction').textContent=tut?'':errors===0?'Smooth operator.':'Not a knot left.';
    $('next').textContent=tut?'Start playing →':'Next mess →';$('share-result').hidden=tut;
    if(tut){write(PROGRESS,5);$('best').textContent='Tutorial complete.';}else{
      const r=record(),prev=r[puzzle.seed],better=!Number.isFinite(prev)||result<prev;
      if(!restored){if(better){delete r[puzzle.seed];r[puzzle.seed]=result;const keys=Object.keys(r);for(const k of keys.slice(0,Math.max(0,keys.length-250)))delete r[k];write(BEST,r);}const s=stats();s.clears++;s.total+=result;s.perfect+=errors===0?1:0;s.fastest=s.fastest===null?result:Math.min(s.fastest,result);s.recent=[...s.recent,result].slice(-10);write(STATS,s);}
      $('best').textContent=better&&!restored?'Personal best. Look at you.':`Best: ${time(record()[puzzle.seed]??result)}`;
    }
    scoreText=`UNARROW #${displaySeed(puzzle.seed)}\n${time(result)} · ${puzzle.arrows.length} arrows · ${errors} mistakes`;
    updateRecord();updateStats();save();status('');$('result').dataset.fresh=String(!restored);$('result').hidden=false;if(!loading)$('result-heading').focus({preventScroll:true});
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
  function fire(a,g){if(loading||finish!==null||(!tutorial()&&start===null)||!active.includes(a))return;begin();
    if(!canEscape(a,occupancy(active,puzzle.size),puzzle.size)){errors++;beep(true);update();save();status(tutorial()?'Blocked. Clear the arrow in front first.':'Bonk! +3 seconds.');bump(a,g);return;}
    beep(false);cancelBumps();shape(g,a.cells,a.direction);g.classList.remove('is-blocked');const keyboard=document.activeElement===g;active=active.filter(x=>x!==a);g.classList.add('is-exiting');g.removeAttribute('tabindex');g.setAttribute('aria-hidden','true');if(keyboard)board.querySelector('.unarrow-arrow:not(.is-exiting)')?.focus({preventScroll:true});queue.push({a,g,sweep:sweep(a,puzzle.size),last:active.length===0});lastShot=Date.now();update();updateProgress();save();status(tutorial()?'Tap any arrow with a clear path.':'');drain();
  }
  function reset(saved=null){if(!puzzle)return;epoch++;stop();queue=[];running.clear();bumps.clear();active=saved?puzzle.arrows.filter(a=>saved.left.includes(a.id)):puzzle.arrows.slice();errors=saved?.errors??0;start=saved?.start??null;finish=saved?.finish??null;lastShot=saved?.lastShot??null;scoreText='';$('result').hidden=true;delete $('result').dataset.fresh;render();update();updateProgress();showReady(!tutorial()&&start===null);status(tutorial()?'Tap an arrow. Clear the way in front of its tip.':'Each blocked shot adds 3 seconds.');if(!active.length){const restored=finish!==null;if(!restored&&Number.isFinite(lastShot)){finish=lastShot;complete(false,true);}else complete(restored);return;}if(start!==null&&!tutorial())timer=setInterval(update,50);save();}
  function load(raw,resume=false){
    const seed=normalizeSeed(raw);if(!seed){status('Invalid puzzle code or link.');return;}
    buffer.setDifficulty(difficultyForSeed(seed)??'hard');
    loading=true;root.dataset.loading='true';root.setAttribute('aria-busy','true');$('loading-panel').hidden=false;if(!reduce.matches)$('coil-motion').beginElement?.();board.inert=true;status('Making a mess…');
    buffer.load(seed,p=>{
      loading=false;delete root.dataset.loading;root.removeAttribute('aria-busy');$('loading-panel').hidden=true;if(!reduce.matches)$('coil-motion').endElement?.();puzzle=p;
      $('seed').textContent=displaySeed(seed);$('seed-input').value=displaySeed(seed);$('mode').textContent=tutorial()?'TUTORIAL':puzzle.difficulty?puzzle.difficulty.toUpperCase():'TIME TRIAL';$('skip').hidden=!tutorial();$('tutorial-mark').hidden=!tutorial();history.replaceState(null,'',link());updateRecord();
      const saved=resume?read(SAVE,null):null;reset(validSave(saved,puzzle)?saved:null);
    },()=>{loading=false;delete root.dataset.loading;root.removeAttribute('aria-busy');$('loading-panel').hidden=true;if(!reduce.matches)$('coil-motion').endElement?.();board.inert=!$('ready').hidden;buffer.setDifficulty(difficultyForSeed(puzzle?.seed)??'hard');status('Could not prepare puzzle. Try New or open the code again.');});
  }
  const next=()=>load(buffer.next(puzzle?.seed));
  function skip(){write(PROGRESS,5);next();}
  $('start').onclick=()=>{if(loading||!puzzle)return;begin();showReady(false);update();save();board.querySelector('.unarrow-arrow')?.focus({preventScroll:true});};
  $('restart').onclick=()=>{if(!loading)reset();};$('replay').onclick=()=>{if(!loading)reset();};$('new').onclick=()=>{if(puzzle&&tutorial())write(PROGRESS,5);next();};$('tutorial').onclick=()=>load(TUTORIAL);$('skip').onclick=skip;$('next').onclick=()=>puzzle&&tutorial()?skip():next();
  $('copy').onclick=()=>puzzle&&!loading&&copy(displaySeed(puzzle.seed));$('share').onclick=()=>puzzle&&!loading&&share(`UNARROW #${displaySeed(puzzle.seed)}`,link());$('share-result').onclick=()=>puzzle&&!loading&&share(scoreText,link());
  $('seed-form').onsubmit=e=>{e.preventDefault();load($('seed-input').value);};
  $('sound').onclick=()=>{sound=!sound;write(SOUND,sound);soundLabel();if(sound)beep(false);};soundLabel();updateStats();
  const supplied=new URL(location.href).searchParams.get('seed'),saved=read(SAVE,null),seed=normalizeSeed(supplied)||(!supplied&&normalizeSeed(saved?.seed))||(Number(read(PROGRESS,0))>0?buffer.next():TUTORIAL);load(seed,true);if(supplied&&!normalizeSeed(supplied)&&!loading)status('Invalid puzzle code. A fresh puzzle was loaded.');
}
