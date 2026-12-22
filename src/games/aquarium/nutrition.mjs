// Accelerated game time: one simulated hour = 25 active seconds.
// Solid marks are a bounded, located subset of the existing detritus pool;
// aging or hiding a mark never creates or destroys additional nutrients.
import { HOUR, SPECIES } from "./species.mjs";
import { sizeFactor } from "./genetics.mjs";

export const FOOD_SINK = .8 * HOUR;
export const FOOD_SPOIL = 2.8 * HOUR;
export const FOOD_TTL = 4.8 * HOUR;
export const WASTE_SINK = .48 * HOUR;
export const WASTE_TTL = 8 * HOUR;
export const DEPOSIT_LIMIT = 96;
export const FEED_GAP = .16 * HOUR;
const clamp = (n, low=0, high=1) => Math.max(low,Math.min(high,n));
const finite = (n,fallback=0) => Number.isFinite(n)?n:fallback;

export const foodAge = (p,now) => Math.max(0,now-p.createdAt);
const fallDuration = (p,waste) => waste&&p.kind==="food"?1:
  (waste?WASTE_SINK:FOOD_SINK*(p.sinking ? .45 : 1))*(.88+.24*((p.id*37%101)/100));
export const foodSinkTime = p => fallDuration(p,false);
export const foodRemaining = p => clamp(finite(p.remaining,1));
export const foodStage = (p,now) => foodAge(p,now)>=FOOD_SPOIL?"decaying":foodAge(p,now)>=foodSinkTime(p)?"settled":"fresh";
export const remainingAt = (p,now) => 1-clamp((foodAge(p,now)-FOOD_SPOIL)/(FOOD_TTL-FOOD_SPOIL));

export function pelletRelief(fish) {
  const def=SPECIES[fish.species];
  const maturity=clamp(fish.growthHours/(def.matureDays*24));
  const appetite=Math.sqrt(def.load)*sizeFactor(fish)*(.70+.30*maturity);
  return clamp(30/appetite,19,48);
}

export function feedPortion(fish) {
  const def=SPECIES[fish.species];
  if(def.filter)return 0;
  // A moderate portion based on body size, not the current hunger slider.
  // Players can still put excess food in a content tank.
  return (def.cleaner ? .48 : 1.2)*30/pelletRelief(fish);
}

export const wantsFood = fish => fish.hunger>=12&&fish.health>0&&!SPECIES[fish.species].filter;
export function canEatPellet(fish,p,now) {
  if(!wantsFood(fish)||foodAge(p,now)>=FOOD_TTL||foodRemaining(p)<=.05)return false;
  // Heavy sinking portions are intended for substrate feeders. After a
  // short head start, any resident can forage for the remaining pellets.
  if(p.sinking&&SPECIES[fish.species].layer!=="bottom"&&foodAge(p,now)<1.8*HOUR)return false;
  // Only scavengers will pick at partially broken-down leftovers.
  return foodAge(p,now)<FOOD_SPOIL||Boolean(SPECIES[fish.species].scavenge);
}

// Food/waste positions derive from saved origin and simulated age. Drift and
// fall duration vary slightly per particle, without another simulation clock.
export const landingX = (p,waste=false,progress=1) => clamp(p.x+(waste&&p.kind==="food"?0:Math.sin(p.id*2.3)*.035*progress),.03,.97);
export function particlePose(p,age,bed,waste=false) {
  const duration=fallDuration(p,waste);
  const progress=clamp(age/duration);
  const start=waste?Math.min(p.y,bed):.10;
  const x=landingX(p,waste,progress);
  return {x,y:start+(bed-start)*progress,resting:Math.max(0,(age-duration)/HOUR),progress};
}

// A deposit adds actual organic matter exactly once. If the visual ledger
// is full, its oldest mark blends into the diffuse substrate (not lost mass).
export function depositOrganic(state,{kind,mass,x,y,createdAt,source=null}) {
  const added=Math.min(Math.max(0,mass),100-state.ecology.detritus);
  if(!(added>0))return 0;
  state.ecology.detritus+=added;
  const bucket=state.deposits??(state.deposits=[]);
  const existing=source===null?null:bucket.find(d=>d.kind===kind&&d.source===source);
  if(existing)existing.mass+=added;
  else {
    if(bucket.length>=DEPOSIT_LIMIT)bucket.shift();
    bucket.push({id:state.nextId++,kind,mass:added,x:clamp(x,.03,.97),y:clamp(y,.06,.96),createdAt,...(source===null?{}:{source})});
  }
  return added;
}

export function reconcileDeposits(state,now=null) {
  if(!state.deposits?.length)return;
  if(now!==null)state.deposits=state.deposits.filter(d=>now-d.createdAt<WASTE_TTL);
  const total=state.deposits.reduce((sum,d)=>sum+d.mass,0);
  if(total>state.ecology.detritus&&total>0)scaleDeposits(state,state.ecology.detritus/total);
}

export function scaleDeposits(state,factor) {
  if(!state.deposits?.length)return;
  for(const d of state.deposits)d.mass*=clamp(factor);
  state.deposits=state.deposits.filter(d=>d.mass>1e-6);
}

const isSettledDeposit=(d,now)=>d.kind==="food"||now-d.createdAt>=fallDuration(d,true);
export function availableDetritus(state,now) {
  const suspended=(state.deposits??[]).reduce((sum,d)=>sum+(isSettledDeposit(d,now)?0:d.mass),0);
  return Math.max(0,state.ecology.detritus-suspended);
}

// The detritus mass is subtracted by grazeNaturally. This only allocates that
// already-accounted consumption to the closest settled solid marks.
export function grazeDeposits(state,amount,x,now) {
  if(!state.deposits?.length||amount<=0)return;
  const available=state.deposits.filter(d=>isSettledDeposit(d,now))
    .sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x)||a.id-b.id);
  for(const d of available){
    if(amount<=0)break;
    const take=Math.min(d.mass,amount);d.mass-=take;amount-=take;
  }
  state.deposits=state.deposits.filter(d=>d.mass>1e-6);
}
