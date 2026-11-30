// Stage-based tuning shared by solo and authoritative online matches.
// Keep roster size fixed throughout a run: losing a tank must not change quotas.
const opening = [
 // total, active cap, interval, movement multiplier, fire cooldown multiplier
 [12,2,4.5,.72,2.5],
 [14,2,4.2,.79,2.2],
 [16,3,4.0,.85,1.9],
 [18,3,3.8,.90,1.7],
 [20,3,3.6,.95,1.5],
];
const compositions = [
 [100,0,0,0], [85,15,0,0], [70,20,10,0],
 [60,20,15,5], [50,20,20,10],
];
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function startingLives(humans,bot=false){return bot?3:humans===1?5:4;}
export function stageRules(stage,humans,bots=0){
 const late=Math.max(0,stage-6), extra=humans-1;
 const [quota,active,interval,speed,fire]=opening[stage-1]??[
  Math.min(36,20+Math.floor(late/3)*2),
  Math.min(6,3+Math.floor(late/9)),
  Math.max(1.65,3.6-late*.055),
  Math.min(1.12,.96+late*.006),
  Math.max(1,1.45-late*.016),
 ];
 // Bots contribute only a fraction of a human seat; bringing help is worthwhile.
 const heavy=Math.min(35,10+Math.floor(late/2)), scout=20+Math.min(5,Math.floor(late/4)), gunner=20+Math.min(10,Math.floor(late/3));
 return {
  objective:stage<6?'elimination':'siege',
  total:quota+extra*6+bots*2,
  cap:Math.min(10,active+extra+Math.floor(bots/2)),
  interval:Math.max(1.25,interval*(1-.08*extra-.025*bots)),
  enemyWeights:compositions[stage-1]??[100-heavy-scout-gunner,scout,gunner,heavy],
  enemySpeed:speed*.88, enemyFire:fire*1.12,
  firstSpawn:stage<=5?3:2,
  spawnGrace:stage<=5?1.1:.65,
  shield:Math.max(2,(humans===1?4:3)-(stage-1)*.15),
  allyHP:humans===1?(stage<=3?3:2):(stage<=5?2:1),
  pickupEvery:stage<=5&&humans===1?3:stage<=10?4:5,
  recovery:true,
 };
}
export function enemyKind(weights,roll){
 let n=clamp(roll,0,1)*100;
 for(let i=0;i<weights.length;i++){n-=weights[i];if(n<0)return i;}
 return weights.findLastIndex(w=>w>0);
}
