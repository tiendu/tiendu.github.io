// Frozen U8 quality profiles. Change only in a new seed version.
const freeze=o=>{Object.values(o).forEach(v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v))freeze(v);});return Object.freeze(o);};
const common={stateCap:200000,samples:512,searchSamples:12,initialAttempts:120,iterations:1200,median:0,width:0,width3:0,weakLong:0,pairs:0,longLength:15,longEdges:2};
export const PROFILES=freeze({
  easy:{...common,name:'easy',size:8,count:12,minLength:3,maxLength:12,maxTurns:12,
    free:[3,5],depth:[.25,.42],diversity:.65,straight:6,inside:0,deep:0,reentries:0,fd:.08,share:.45,mean:[.12,.26],median:0,width:0,width3:0,local:.25,forced:[0,.35],episodes:0,interior:.30,shock:4,early:.55,mid:.30,contact:.22},
  medium:{...common,name:'medium',size:10,count:18,minLength:3,maxLength:18,maxTurns:15,
    free:[3,5],depth:[.35,.55],diversity:.75,straight:5,inside:.10,deep:.05,reentries:.6,fd:.12,share:.25,mean:[.23,.36],median:.18,width:1.5,width3:.15,local:.15,forced:[.05,.50],episodes:.04,interior:.45,shock:4,early:.62,mid:.38,contact:.30},
  hard:{...common,name:'hard',size:14,count:28,minLength:4,maxLength:28,maxTurns:21,
    free:[2,3],depth:[.55,.80],diversity:.85,straight:4,inside:.25,deep:.15,reentries:1.5,fd:.17,share:.12,mean:[10.5/27,11.5/27],median:10/27,width:2.5,width3:.5,local:.03,forced:[.25,.65],episodes:.12,interior:.65,shock:3,early:.70,mid:.45,contact:.40},
  evil:{...common,name:'evil',size:18,count:42,minLength:4,maxLength:36,maxTurns:27,
    free:[2,3],depth:[.55,.80],diversity:.85,straight:6,inside:.25,deep:.17,reentries:1.5,fd:.17,share:.12,mean:[.40,.45],median:10/27,width:2.5,width3:.5,local:.02,forced:[.25,.65],episodes:.12,interior:.65,shock:3,early:.70,mid:.45,contact:.40}
});
export function getProfile(name){if(!Object.hasOwn(PROFILES,name))throw Error('Unknown difficulty: '+name);return PROFILES[name];}
// Preserve U7 length cost and the Evil experiment's count scaling.
export function minUnlock(length,count){return Math.ceil((length>=21?14:length>=15?8:length>=8?3:0)*(count-1)/27);}
