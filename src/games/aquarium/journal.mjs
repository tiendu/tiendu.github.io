import { SPECIES, PLANTS, HOUR, DAY } from "./species.mjs";
const has=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const countOf=v=>Number.isFinite(v)?Math.min(1e9,Math.max(0,Math.floor(v))):0;
const validTime=(v,fallback,created,now)=>Number.isFinite(v)?Math.max(created,Math.min(now,v)):fallback;
const RARES=["golden","albino"];
const HISTORY_LIMIT=64;
const journalKinds=["discovery","birth","variant","bloom","algae","snails","season","recovery","growth","oxygen","biofilm"];
const shortName=(v)=>typeof v==="string"?v.slice(0,32):"";
export function emptyJournal() {
  return {species:{},plants:{},history:[],oldest:null,flags:{algae:false,snails:false,season:null,oxygenLow:false,matureFilm:false}};
}
export function noteJournal(state,kind,message,time) {
  if(!state.journal)return;
  state.journal.history.unshift({kind,message,time});
  state.journal.history.length=Math.min(HISTORY_LIMIT,state.journal.history.length);
}
export function seasonFor(state,now) {
  const n=Math.floor(Math.max(0,now-state.createdAt)/(4*DAY))%4;
  return ["Spring","Summer","Autumn","Winter"][n];
}
export function observeResident(state,fish,time,born=false) {
  const j=state.journal;if(!j)return;
  const first=!has(j.species,fish.species);
  const entry=j.species[fish.species]??(j.species[fish.species]={first:time,seen:0,born:0,lost:0,generation:1,variants:[]});
  entry.seen=countOf(entry.seen+1);if(born)entry.born=countOf(entry.born+1);
  entry.generation=Math.max(entry.generation,fish.generation||1);
  if(first)noteJournal(state,"discovery",SPECIES[fish.species].label+" first recorded.",time);
  observeVariant(state,fish,time);
}
export function observeVariant(state,fish,time) {
  const entry=state.journal?.species[fish.species];
  if(entry&&RARES.includes(fish.rare)&&!entry.variants.includes(fish.rare)){
    entry.variants.push(fish.rare);entry.variants.sort((a,b)=>RARES.indexOf(a)-RARES.indexOf(b));
    noteJournal(state,"variant",fish.rare[0].toUpperCase()+fish.rare.slice(1)+" "+SPECIES[fish.species].label+" discovered.",time);
  }
}
export function observePlant(state,plant,time) {
  const j=state.journal;if(!j)return;
  if(!has(j.plants,plant.species)){
    j.plants[plant.species]={first:time,seen:0};
    noteJournal(state,"discovery",PLANTS[plant.species].label+" first recorded.",time);
  }
  j.plants[plant.species].seen=countOf(j.plants[plant.species].seen+1);
}
export function observeAge(state,fish,time) {
  const j=state.journal;if(!j)return;
  const age=Math.min(Math.ceil(SPECIES[fish.species].lifespanDays*24)+24,Math.max(0,Math.floor((time-fish.bornAt)/HOUR)));
  if(!j.oldest||age>j.oldest.hours)j.oldest={species:fish.species,name:fish.name,hours:age,generation:fish.generation||1};
  const entry=j.species[fish.species];
  if(entry){entry.generation=Math.max(entry.generation,fish.generation||1);observeVariant(state,fish,time);}
}
export function observeDeath(state,fish,time) {
  observeAge(state,fish,time);
  const entry=state.journal?.species[fish.species];
  if(entry)entry.lost=countOf(entry.lost+1);
}
export function updateJournal(state,now) {
  const j=state.journal;if(!j)return;
  for(const f of state.fish)observeAge(state,f,now);
  const season=seasonFor(state,now);
  if(j.flags.season!==season){
    if(j.flags.season!==null)noteJournal(state,"season",season+" light arrived.",now);
    j.flags.season=season;
  }
  const algae=state.ecology.algae>=67;
  if(algae&&!j.flags.algae)noteJournal(state,"algae","An algae bloom developed.",now);
  if(state.ecology.algae<=38)j.flags.algae=false;
  else if(algae)j.flags.algae=true;
  if(state.ecology.oxygen<35&&!j.flags.oxygenLow){
    noteJournal(state,"oxygen","Oxygen fell; the ecosystem is under stress.",now);j.flags.oxygenLow=true;
  }else if(state.ecology.oxygen>=65)j.flags.oxygenLow=false;
  if(state.ecology.biofilm>=35&&!j.flags.matureFilm){
    noteJournal(state,"biofilm","A mature layer of biofilm established.",now);j.flags.matureFilm=true;
  }else if(state.ecology.biofilm<15)j.flags.matureFilm=false;
  const snails=state.fish.filter(f=>f.species==="ramshorn").length;
  if(snails>=4&&!j.flags.snails){noteJournal(state,"snails","A ramshorn colony established itself.",now);j.flags.snails=true;}
  else if(snails<2)j.flags.snails=false;
}

// Validate imported data. Known catalogue keys only, bounded history/counters,
// and no fabricated historical discoveries on migration.
export function normalizeJournal(raw,state,now) {
  const j=emptyJournal(), created=state.createdAt;
  if(!raw||typeof raw!=="object"){
    state.journal=j;
    for(const f of state.fish)observeResident(state,f,now);
    for(const p of state.plants)observePlant(state,p,now);
    updateJournal(state,now);
    return j;
  }
  for(const species of Object.keys(SPECIES)){
    const r=raw.species?.[species];
    if(!r||typeof r!=="object")continue;
    j.species[species]={first:validTime(r.first,now,created,now),seen:countOf(r.seen),born:countOf(r.born),lost:countOf(r.lost),
      generation:Math.max(1,countOf(r.generation)),variants:RARES.filter(v=>Array.isArray(r.variants)&&r.variants.includes(v))};
  }
  for(const species of Object.keys(PLANTS)){
    const r=raw.plants?.[species];if(!r||typeof r!=="object")continue;
    j.plants[species]={first:validTime(r.first,now,created,now),seen:countOf(r.seen)};
  }
  j.history=(Array.isArray(raw.history)?raw.history:[]).slice(0,HISTORY_LIMIT).filter(r=>r&&journalKinds.includes(r.kind)&&typeof r.message==="string"&&Number.isFinite(r.time))
    .map(r=>({kind:r.kind,message:r.message.slice(0,160),time:validTime(r.time,now,created,now)}));
  if(raw.oldest&&has(SPECIES,raw.oldest.species)&&Number.isFinite(raw.oldest.hours))
    j.oldest={species:raw.oldest.species,name:shortName(raw.oldest.name)||SPECIES[raw.oldest.species].label,hours:Math.min(countOf(raw.oldest.hours),Math.ceil(SPECIES[raw.oldest.species].lifespanDays*24)+24),generation:Math.max(1,countOf(raw.oldest.generation))};
  j.flags={algae:raw.flags?.algae===true,snails:raw.flags?.snails===true,oxygenLow:raw.flags?.oxygenLow===true,matureFilm:raw.flags?.matureFilm===true,season:["Spring","Summer","Autumn","Winter"].includes(raw.flags?.season)?raw.flags.season:null};
  // A save with a damaged or partial catalogue still observes living species
  // that were absent from it, without inflating counts on a normal reload.
  state.journal=j;
  const recordedSpecies=new Set(Object.keys(j.species)), recordedPlants=new Set(Object.keys(j.plants));
  for(const f of state.fish)if(!recordedSpecies.has(f.species)){observeResident(state,f,now);observeAge(state,f,now);}
  for(const p of state.plants)if(!recordedPlants.has(p.species))observePlant(state,p,now);
  return j;
}
