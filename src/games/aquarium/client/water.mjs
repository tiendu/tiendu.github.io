import { mixColor, artHash } from "./art.mjs";

// One continuous light field drives the surface, scenery and residents.
// Quantization bounds color work without introducing a changing random noise.
export function waterPalette(light, haze) {
  const twilight = light.phase==="Dawn" || light.phase==="Dusk";
  const n = light.level;
  const seasonSky={Spring:"#213f3c",Summer:"#1b4145",Autumn:"#414332",Winter:"#1b3249"};
  const seasonBeam={Spring:"#9ed3ab",Summer:"#a3ddd0",Autumn:"#c5b77b",Winter:"#85adc9"};
  const sky = twilight ? "#304842" : seasonSky[light.season]??"#183b40";
  const top = mixColor(mixColor("#0a182a",sky,n), "#3b482c", haze*.72);
  const mid = mixColor(mixColor("#091321","#10292b",n), "#293722", haze*.80);
  const bed = mixColor(mixColor("#070d18","#101d1b",n), "#252d19", haze*.80);
  const beam = mixColor(twilight?"#a9a56d":seasonBeam[light.season]??"#8bcac1","#607340",haze*.65);
  return {top,mid,bed,beam,night:n<.25,level:n,haze};
}

export function causticLevel(x,y,t,level,haze) {
  const a = Math.sin(x*17+y*11+t*.60);
  const b = Math.sin(x*27-y*13-t*.38);
  return Math.max(0, Math.min(3, Math.floor((a+b+2)*.97*level*(1-haze*.8))));
}

export function submergedColor(color, depth, slot, water, emissive=false) {
  const z=Math.max(0,Math.min(1,depth));
  // Fish in front retain highlights; rear fish lose contrast and take on
  // the water tint, independently of their species' actual colors.
  let shaded = mixColor(color,water.mid,(1-z)*(emissive?.40:.27)+water.haze*.25);
  shaded = mixColor(water.mid,shaded,emissive?.82+water.level*.12+z*.06:.74+water.level*.26);
  if(emissive&&z>.63)shaded=mixColor(shaded,"#e3ebe1",(z-.63)*.19*water.level*(1-water.haze));
  return mixColor(shaded,water.beam,slot*.075*(.55+z*.45));
}

// Rays are a sparse printable-character field, broader near the surface.
// Static sampling positions prevent flicker while the light drifts.
export function waterRays(cols,rows,t,water) {
  if (water.level < .28 || water.haze > .79) return [];
  const marks=[];
  const strength=water.level*(1-water.haze);
  for(let y=2;y<rows*.86;y++) for(let x=0;x<cols;x++){
    const nx=x/cols,ny=y/rows;
    const u=nx-ny*.18+Math.sin(t*.12)*.026;
    const ray=Math.max(0,Math.cos((u-.22)*19))**12;
    const secondary=Math.max(0,Math.cos((nx+ny*.11-.67)*25))**16;
    const brightness=Math.max(ray,secondary*.72)*(1-ny)*strength;
    if(artHash(x*157+y*89+12)<brightness*.53) marks.push({x,y,char:brightness>.49?"'":".",color:mixColor(water.mid,water.beam,.19+brightness*.38)});
  }
  return marks;
}
