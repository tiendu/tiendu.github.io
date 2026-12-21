import { artHash, mixColor } from "./art.mjs";

// Geometry is expressed in fine glyph cells relative to an object's anchor.
// All visible marks are printable ASCII. Colors are material + light codes,
// not baked-in images, and remain independent of simulation state.
const SCENE_RAMP = ".,:;+=*#%";
const SCENE_LEVELS = 8;
const SCENE_MATERIALS = ["body", "vein", "stem", "shadow", "tip", "root", "petal", "bark"];
const sceneUnit = v => Math.max(0, Math.min(1, v));
const sceneNoise = (seed, x = 0, y = 0) => artHash(seed * 331.7 + x * 17.13 + y * 53.31);
const sceneLerp = (a,b,t) => a + (b-a)*t;
const materialCode = (kind, light) => SCENE_MATERIALS.indexOf(kind) * SCENE_LEVELS + Math.round(sceneUnit(light) * (SCENE_LEVELS-1));
const shadeGlyph = (light, coverage = 1) => SCENE_RAMP[Math.round(sceneUnit((.16 + .74 * light) * Math.sqrt(coverage)) * (SCENE_RAMP.length-1))];
const directionGlyph = (dx,dy) => Math.abs(dy)<Math.abs(dx)*.30?"-":Math.abs(dx)<Math.abs(dy)*.35?"|":dx*dy>0?"\\":"/";

// A sparse, immutable glyph shape. Brushes layer in creation order; roots
// and rear stems are painted first, then the lit front leaves.
class SceneryBrush {
  constructor(aspect, seed) { this.aspect=aspect; this.seed=seed; this.cells=new Map(); }
  mark(x,y,light,kind="body",glyph=null,coverage=1) {
    x=Math.round(x); y=Math.round(y);
    this.cells.set(x+","+y,{x,y,char:glyph||shadeGlyph(light,coverage),code:materialCode(kind,light)});
  }
  finish() { return Object.freeze([...this.cells.values()].map(Object.freeze)); }
  // A tapered cylindrical stroke, shaded across its diameter. Branches and
  // stems use the same surface calculation; wood gets longitudinal grain.
  stroke(a,b,r0=.5,r1=r0,kind="stem",texture=false) {
    const [ax,ay]=a,[bx,by]=b, dx=bx-ax, dy=(by-ay)*this.aspect;
    const length2=dx*dx+dy*dy;
    const r=Math.max(r0,r1)+.6;
    const x0=Math.floor(Math.min(ax,bx)-r),x1=Math.ceil(Math.max(ax,bx)+r);
    const y0=Math.floor(Math.min(ay,by)-r/this.aspect),y1=Math.ceil(Math.max(ay,by)+r/this.aspect);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const px=x-ax,py=(y-ay)*this.aspect,t=sceneUnit((px*dx+py*dy)/(length2||1));
      const ox=px-dx*t,oy=py-dy*t,d=Math.hypot(ox,oy);
      const radius=sceneLerp(r0,r1,t), coverage=sceneUnit((radius+.55-d)*1.5);
      if(coverage<.17)continue;
      const z=Math.sqrt(Math.max(0,1-(d/Math.max(radius,.4))**2));
      let light=.22+.46*z-.10*(oy/Math.max(radius,.5))-.07*(ox/Math.max(radius,.5));
      const grain=sceneNoise(this.seed,x,y);
      if(texture)light+=.12*Math.sin(t*22+oy*2)+.09*(grain-.5);
      const glyph=radius<.8&&coverage>.5?directionGlyph(dx,dy):null;
      this.mark(x,y,light*sceneLerp(.62,1,coverage),kind,glyph,coverage);
    }
  }
  path(points,r0,r1,kind="stem",texture=false) {
    for(let i=1;i<points.length;i++){
      const t0=(i-1)/(points.length-1),t1=i/(points.length-1);
      this.stroke(points[i-1],points[i],sceneLerp(r0,r1,t0),sceneLerp(r0,r1,t1),kind,texture);
    }
  }
  // A lens-shaped leaf: projected midrib, rolled outer edges, angled
  // secondary veins and a taper at both ends. Width is in x-glyph units.
  leaf(a,b,width,kind="body",bend=0) {
    const [ax,ay]=a,[bx,by]=b,dx=bx-ax,dy=(by-ay)*this.aspect;
    const l=Math.hypot(dx,dy);
    if(l<.4){this.mark(ax,ay,.5,kind);return;}
    const rx=width+Math.abs(bend)+1;
    for(let y=Math.floor(Math.min(ay,by)-rx/this.aspect);y<=Math.ceil(Math.max(ay,by)+rx/this.aspect);y++){
      for(let x=Math.floor(Math.min(ax,bx)-rx);x<=Math.ceil(Math.max(ax,bx)+rx);x++){
        const px=x-ax,py=(y-ay)*this.aspect,t=(px*dx+py*dy)/(l*l);
        if(t<-.03||t>1.03)continue;
        const tt=sceneUnit(t),mid=Math.sin(Math.PI*tt);
        const side=(px*(-dy)+py*dx)/l-bend*mid;
        const half=Math.max(.30,width*mid**.76);
        const coverage=sceneUnit((half+.45-Math.abs(side))*1.55);
        if(coverage<.14)continue;
        const n=side/half;
        const curve=Math.sqrt(Math.max(0,1-n*n));
        const fleck=sceneNoise(this.seed,x,y);
        let light=.23+.43*curve-.16*n+.10*Math.sin(Math.PI*tt)+(fleck-.5)*.07;
        let mat=kind;
        if(kind!=="petal"&&Math.abs(side)<.40&&half>1.15&&tt>.16&&tt<.86){mat="vein";light+=.09;}
        else if(kind!=="petal"&&half>1.6&&Math.abs(side)>.50&&((tt*5+Math.abs(n)*.65)%1)<.14){mat="vein";light+=.06;}
        else if(tt>.82)mat=kind==="petal"?"petal":"tip";
        const glyph=coverage<.40?".":shadeGlyph(light+(fleck-.5)*.17,coverage);
        this.mark(x,y,light*sceneLerp(.58,1,coverage),mat,glyph,coverage);
      }
    }
  }
  // A curved strap leaf. The center follows its own growth arc and the
  // outer edge rolls away from the light rather than using a line of pipes.
  ribbon(x,base,height,lean,w,phase) {
    const h=Math.max(2,Math.round(height));
    let prev=x;
    for(let k=0;k<=h;k++){
      const t=k/h,center=x+lean*t*t+Math.sin(t*2.8+phase)*t*1.1;
      if(w<.75){
        this.mark(center,base-k,.44+.25*t,k<2?"stem":t>.86?"tip":"body",directionGlyph(center-prev,-this.aspect));
        prev=center;
        continue;
      }
      const width=Math.max(.35,w*(.30+.7*Math.sin(Math.PI*t))*(1-.55*t**3));
      for(let i=Math.floor(center-width-.5);i<=Math.ceil(center+width+.5);i++){
        const n=(i-center)/width,coverage=sceneUnit((width+.55-Math.abs(i-center))*1.5);
        if(coverage<.17)continue;
        const z=Math.sqrt(Math.max(0,1-n*n));
        const grain=sceneNoise(this.seed,i,base-k);
        const light=(.20+.48*z-.17*n+.11*t+.08*(grain-.5))*sceneLerp(.6,1,coverage);
        const glyph=coverage<.36?".":Math.abs(n)<.25&&width>1.45?"|":shadeGlyph(light+(grain-.5)*.18,coverage);
        this.mark(i,base-k,light,k<2?"stem":t>.86?"tip":"body",glyph,coverage);
      }
    }
  }
  ellipse(cx,cy,rx,ry,kind="body",rough=0,notch=false) {
    for(let y=Math.floor(cy-ry-1);y<=Math.ceil(cy+ry+1);y++)for(let x=Math.floor(cx-rx-1);x<=Math.ceil(cx+rx+1);x++){
      const u=(x-cx)/rx,v=(y-cy)/Math.max(.6,ry),n=sceneNoise(this.seed,x,y);
      const r=u*u+v*v;
      if(notch&&u>.12&&Math.abs(v)<u*.36)continue;
      const coverage=sceneUnit((1.16-r+rough*(n-.5))*2.4);
      if(coverage<.16)continue;
      const z=Math.sqrt(Math.max(0,1-r));
      const light=(.26+.46*z-.12*u-.17*v+(n-.5)*.12)*sceneLerp(.58,1,coverage);
      this.mark(x,y,light,kind,null,coverage);
    }
  }
}

const plantCache=new Map(), decorCache=new Map(), gravelCache=new Map();
function cachedScene(cache,key,build,limit=160) {
  if(cache.has(key))return cache.get(key);
  const value=build();
  if(cache.size>=limit)cache.delete(cache.keys().next().value);
  cache.set(key,value);
  return value;
}

// Growth stage is quantized finely enough for visible development, while
// the animated current deforms the cached leaves instead of rebuilding them.
export function plantScenery(plant, grid) {
  const {sx,sy,rows,aspect}=grid;
  const g=Math.max(.05,Math.round(sceneUnit(plant.growth)*16)/16),seed=plant.seed;
  const key=[plant.species,seed,g,plant.showBloom??true,sx.toFixed(3),sy.toFixed(3),rows,aspect.toFixed(3)].join(":");
  return cachedScene(plantCache,key,()=>{
    const b=new SceneryBrush(aspect,seed);
    const rand=(i,j=0)=>sceneNoise(seed,i,j);
    const stalk=(a,c,r=.44)=>b.stroke(a,c,r,.30,"stem");
    const X=v=>v*sx,Y=v=>v*sy;
    switch(plant.species){
      case "grass":{
        const blades=Math.round(5+g*11);
        for(let i=0;i<blades;i++){
          const q=i/(blades-1)-.5;
          const h=Y((1.4+g*3.6)*(.45+.67*rand(i,7)));
          b.ribbon(X(q*(2+g*3)+rand(i)*.65),0,h,X(q*(2.4+g*2.0)+(rand(i,1)-.5)*1.5),.38+.26*g,rand(i,2)*3.14);
        }
        break;
      }
      case "vallisneria":{
        const count=Math.round(3+g*4);
        for(let i=0;i<count;i++){
          const q=(i-(count-1)/2)/(count/2);
          const h=(.14+g*.37)*rows*(.58+.47*rand(i,3));
          b.ribbon(X(q*1.65),0,h,X(q*(3.4+g*5)+(rand(i,7)-.5)*2),X(.32+.20*g+rand(i,1)*.14),rand(i,2)*4);
        }
        break;
      }
      case "anubias":{
        const count=Math.round(3+g*6);
        const h=Y(1.4+g*3.8);
        const leaves=[];
        for(let i=0;i<count;i++){
          const side=i%2?1:-1,q=.35+i/count;
          const base=[side*X(.6+rand(i,2)*.7),-h*q*(.70+rand(i,3)*.30)];
          const end=[base[0]+side*X(1.5+g*2.3+rand(i)*1.3),base[1]-Y(.6+rand(i,4)*1.6)];
          stalk([X((rand(i,5)-.5)*1.0),0],base,.55);
          leaves.push([base,end,X(.7+g*.65),side*.3]);
        }
        b.stroke([X(-1.5),0],[X(1.4),-Y(.15)],.8,.44,"root");
        for(const [a,c,w,bend] of leaves)b.leaf(a,c,w,"body",bend);
        break;
      }
      case "marimo":{
        const n=1+Math.floor(g*2);
        for(let i=0;i<n;i++){
          const r=(.9+g*1.85)*(.75+rand(i,6)*.30);
          const cx=X((i-(n-1)/2)*(2.2+g*.7)+(rand(i,7)-.5)*.8);
          b.ellipse(cx,-Y(r*.74),X(r),Y(r*.87),"body",.24);
          for(let j=0;j<Math.ceil(9+g*17);j++){
            const x=Math.round(cx+(rand(j,i+11)-.5)*X(r*2)),y=Math.round(-Y(r*1.65*rand(j,i+23)));
            if(b.cells.has(x+","+y))b.mark(x,y,.39+rand(j,i+37)*.39,"tip",rand(j,i+41)>.65?"*":":");
          }
        }
        break;
      }
      case "moss":{
        const radius=X(1.8+g*3.2),h=Y(.8+g*1.6);
        for(let i=0;i<Math.round(5+g*12);i++){
          const x=(rand(i,4)-.5)*radius*1.8;
          const y=-rand(i,2)*h*(1-Math.abs(x)/(radius*1.25));
          b.ellipse(x,y,X(.55+g*.7+rand(i)*.65),Y(.4+rand(i,1)*.65),"body",.45);
        }
        for(let i=0;i<8+Math.round(g*18);i++){
          const x=Math.round((rand(i,9)-.5)*radius*2),y=Math.round(-rand(i,3)*h);
          if(b.cells.has(x+","+y))b.mark(x,y,.5+rand(i,1)*.24,"tip",rand(i,8)>.6?"*":":");
        }
        break;
      }
      case "fern":{
        const count=Math.round(2+g*4);
        const h=rows*(.10+g*.30);
        for(let i=0;i<count;i++){
          const side=(i-(count-1)/2)/(count/2),length=h*(.64+rand(i,1)*.45),lean=X(side*(2.3+g*3.7));
          const point=t=>[X(side*.7)+lean*t*t,-length*t];
          b.path([point(0),point(.33),point(.66),point(1)],.55,.3,"stem");
          const n=Math.max(4,Math.round(length/2.8));
          for(let j=1;j<n;j++){
            const t=j/n,a=point(t),spread=X((1.0+1.8*g)*Math.sin(Math.PI*t)**.60);
            b.leaf(a,[a[0]-spread,a[1]-Y(.8+g*.4)],X(.35+g*.24),"body",-.2);
            b.leaf([a[0]+.25,a[1]-.5],[a[0]+spread,a[1]-Y(1.0+g*.3)],X(.35+g*.28),"body",.2);
          }
          b.leaf(point(.82),point(1),X(.60),"tip");
        }
        break;
      }
      case "ludwigia": case "rotala":{
        const red=plant.species==="ludwigia",count=Math.round(2+g*3);
        const h=rows*(.11+g*(red?.40:.44));
        for(let i=0;i<count;i++){
          const side=(i-(count-1)/2)/(count/2),length=h*(.60+rand(i,2)*.43),lean=X(side*(1.6+g*2.5));
          const point=t=>[X(side*1.9)+lean*t*t+Math.sin(t*2.4+i)*.9,-length*t];
          b.path([point(0),point(.33),point(.66),point(1)],.50,.28,"stem");
          const pairs=Math.max(3,Math.round(length/(red?5:3.5)));
          for(let j=1;j<=pairs;j++){
            const t=j/(pairs+1),a=point(t),scale=.54+.46*Math.sin(Math.PI*t);
            const len=X((red?1.9:1.4)+g*(red?1.15:.70))*scale;
            const w=X(red?.82:.34)*(.75+g*.4)*scale;
            const lift=Y(red?.88:1.06);
            b.leaf(a,[a[0]-len,a[1]-lift],w,"body",-.25);
            b.leaf([a[0]+.3,a[1]-.6],[a[0]+len,a[1]-lift-.6],w,"body",.25);
          }
          b.leaf(point(.9),point(1.05),X(red?.70:.43),"tip");
        }
        break;
      }
      case "duckweed": case "frogbit":{
        const frog=plant.species==="frogbit",count=Math.round(frog?2+g*3:4+g*9);
        const radius=X((frog?2.6:1.8)+g*(frog?4.5:3.0));
        const pads=[];
        for(let i=0;i<count;i++){
          const x=frog?((i/Math.max(1,count-1)-.5)*radius*1.8+(rand(i,3)-.5)*X(.7)):(rand(i,3)-.5)*radius*2,y=rand(i,2)*Y(.8);
          const w=X(frog?1.05+g*.8+rand(i)*.45:.36+rand(i)*.55),h=Y(frog?.6+rand(i,7)*.45:.27+rand(i,7)*.2);
          if(frog){
            const len=Y(1.2+g*(1.8+rand(i,8)*2.6));
            for(let j=0;j<2+Math.round(g);j++){
              const start=[x+(j-1)*w*.34,y+h*.3],end=[start[0]+X((rand(i,j+21)-.5)*1.5),y+len*(.68+rand(i,j+32)*.38)];
              const mid=[sceneLerp(start[0],end[0],.35)+.6,sceneLerp(start[1],end[1],.55)];
              b.path([start,mid,end],.34,.24,"root");
              if(j%2===0)b.stroke(mid,[mid[0]-X(.65),mid[1]+Y(.65)],.24,.20,"root");
            }
          }
          pads.push([x,y,w,h]);
        }
        for(const [x,y,w,h] of pads)b.ellipse(x,y,w,h,"body",.12);
        for(const [x,y,w,h] of pads)if(frog&&w>2.5)b.mark(x,y,.73,"vein","-");
        break;
      }
      case "lily":{
        const r=X(2.3+g*2.6),h=Y(.85+g*.8);
        // A long submerged stem reaches toward the bed, pad and bloom float.
        const depth=Math.max(5,rows-Y(5));
        b.path([[0,1],[X(-.6),depth*.35],[X(.8),depth*.66],[X(.4),depth]],.43,.31,"stem");
        b.ellipse(-r*.16,0,r,h,"body",.05,true);
        b.leaf([-.6,0],[-r*.90,-h*.25],.40,"vein");
        b.leaf([-.4,0],[-r*.52,h*.67],.34,"vein");
        if(g>.68&&plant.showBloom!==false){
          const cx=X(.4),cy=-Y(.60);
          for(let i=0;i<7;i++){
            const a=(i-3)*.40;
            b.leaf([cx,cy],[cx+Math.sin(a)*X(2.0),cy-Math.cos(a)*Y(1.5)],X(.43),"petal");
          }
          b.mark(cx,cy,.88,"petal","*");
        }
        break;
      }
    }
    return b.finish();
  });
}

// Irregular convex stone with shadowed facets and mineral seams. Caves use
// the very same surface, but cut a true negative-space arch from the front.
function boulder(brush,cx,base,rx,h,seed,cave=false) {
  const rand=(x,y)=>sceneNoise(seed,x,y);
  const skew=(rand(3,4)-.5)*.36;
  for(let y=Math.floor(base-h-2);y<=Math.ceil(base);y++)for(let x=Math.floor(cx-rx-1);x<=Math.ceil(cx+rx+1);x++){
    const nx=(x-cx)/rx,depth=(base-y)/h;
    if(Math.abs(nx)>1.06||depth<-.02)continue;
    const arch=Math.pow(Math.max(0,1-(nx+skew*depth)**2),.49);
    const lip=arch*(.94+.10*Math.sin(nx*7+seed*6)+.045*Math.sin(nx*16));
    const cov=sceneUnit((lip-depth+.035)*h*.9);
    if(cov<.16)continue;
    const hx=(nx-.055)/.43;
    if(cave&&Math.abs(hx)<1&&depth<.58*Math.sqrt(1-hx*hx))continue;
    const z=Math.sqrt(Math.max(0,1-(nx*.91)**2-(depth-.42)**2*.95));
    const facet=Math.sin(nx*5.6+depth*2.9+seed*9)>.22?.085:-.075;
    const fracture=Math.abs(Math.sin(nx*7.5+depth*4.4+seed*6))<.075;
    let light=.22+.40*z+.23*depth-.17*nx+facet+(rand(x,y)-.5)*.12;
    let mat="body";
    if(fracture){light*=.63;mat="shadow";}
    if(cave&&Math.abs(hx)<1.18&&depth<.65){light*=.68;mat="shadow";}
    brush.mark(x,y,light*sceneLerp(.6,1,cov),mat,null,cov);
  }
}
export function decorScenery(item, grid) {
  const {sx,sy,aspect}=grid,seed=item.seed;
  const key=[item.species,seed,sx.toFixed(3),sy.toFixed(3),aspect.toFixed(3)].join(":");
  return cachedScene(decorCache,key,()=>{
    const b=new SceneryBrush(aspect,seed);
    const X=v=>v*sx,Y=v=>v*sy;
    const side=seed>.5?-1:1;
    if(item.species==="rock"){
      const r=X(3.0+seed*2.3),h=Y(2.2+sceneNoise(seed,9)*2.5);
      boulder(b,-side*r*.34,-Y(.15),r*.78,h,seed);
      boulder(b,side*r*.40,0,r*.64,h*.55,seed+.31);
      boulder(b,-side*r*.90,0,r*.36,h*.36,seed+.67);
    }else if(item.species==="cave"){
      const r=X(5.6+seed*1.1),h=Y(4.4+seed*.9);
      boulder(b,0,0,r,h,seed,true);
      boulder(b,side*r*.85,0,r*.32,h*.39,seed+.61);
    }else{
      const point=(x,y)=>[X(x*side),Y(y)];
      const ridge=point(.9,-2.65-seed*1.1);
      const branches=[
        [[point(-8.2,0),point(-3.7,-1.5),ridge,point(5.5,-1.9),point(8.0,-.4)],X(1.30),X(.62)],
        [[ridge,point(3.4,-4.5),point(5.3,-6.4-seed),point(6.8,-7.0-seed)],X(.86),X(.20)],
        [[point(-2.5,-1.7),point(-3.8,-3.9),point(-5.6,-5.4-seed*1.5)],X(.66),X(.16)],
        [[point(2.3,-3.4),point(5.0,-3.8),point(7.0,-3.2)],X(.45),X(.18)],
        [[point(-1.0,-2.0),point(-2.6,-.6),point(-5.1,0)],X(.59),X(.23)],
        [[point(5.2,-1.7),point(6.4,-.6),point(8.7,0)],X(.40),X(.20)],
      ];
      for(const [points,a,c] of branches)b.path(points,a,c,"bark",true);
    }
    return b.finish();
  });
}

// Small gravel clusters are reconstructed from fixed tank seed and floor
// shape. This is separate from the coarse, simulation-linked waste marks.
export function gravelScenery(grid, seed, ground) {
  const {cols,rows,sx,sy}=grid;
  const key=[cols,rows,sx.toFixed(3),sy.toFixed(3),seed].join(":");
  return cachedScene(gravelCache,key,()=>{
    const marks=[];
    // Jittered pebble centers. Search neighboring tiles, not a stripe
    // pattern: gaps and pebble edges give the bed actual negative space.
    const cellX=5.5,cellY=3.2;
    const stone=(tx,ty)=>{
      const n=sceneNoise(seed,tx,ty);
      // Patches of coarse gravel alternate with small sand grains and
      // scattered pebbles. Seeded, not animated or simulation-affecting.
      const patch=.5+.5*Math.sin(tx*.83+Math.cos(ty*.71+seed)*2.3+seed*9);
      const size=.64+patch*.66;
      return {x:(tx+.5)*cellX+(sceneNoise(seed,tx+901,ty)-.5)*3.5,
        y:(ty+.5)*cellY+(sceneNoise(seed,tx,ty+887)-.5)*1.8,
        rx:(1.45+n*1.50)*size,ry:(.77+sceneNoise(seed,tx+15,ty+31)*.85)*size,n};
    };
    for(let x=0;x<cols;x++){
      const start=Math.max(0,Math.floor(ground(x/sx)*sy));
      for(let y=start;y<rows;y++){
        const d=y-start, tx=Math.floor(x/cellX),ty=Math.floor(d/cellY);
        let best=null,dist=Infinity;
        for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
          const p=stone(tx+i,ty+j),u=(x-p.x)/p.rx,v=(d-p.y)/p.ry;
          const r=u*u+v*v;
          if(r<dist){dist=r;best={...p,u,v};}
        }
        const fleck=sceneNoise(seed,x,y),dim=1-d/Math.max(11,(rows-start)*1.75);
        // The visible top layer has full pebble detail. Below it the bed
        // fades into a sparse shadow instead of becoming an unbroken carpet.
        if(d>5&&fleck<Math.min(.76,(d-5)*.075))continue;
        if(dist>1.12){
          if(fleck>.85)marks.push(Object.freeze({x,y,char:".",code:materialCode("shadow",.20*dim)}));
          continue;
        }
        const edge=sceneUnit((1.15-dist)*2.2),z=Math.sqrt(Math.max(0,1-dist));
        const light=(.19+.45*z-.11*best.u-.14*best.v+.15*(best.n-.5)+.09*(fleck-.5))*dim*sceneLerp(.62,1,edge);
        const glyph=edge<.35?".":shadeGlyph(light,edge);
        marks.push(Object.freeze({x,y,char:glyph,code:materialCode(best.n>.77?"vein":best.n<.26?"root":"body",light)}));
      }
    }
    return Object.freeze(marks);
  },8);
}

// Per-object material shades. Lighting remains quieter than resident fish,
// especially at night; leaves brown with declining vitality, rock gains a
// green tint with existing algae. No new biological properties are stored.
export function sceneryColors(base, illumination, {vitality=100, algae=0, plant=false}={}) {
  const aged=plant?mixColor(base,"#8a7445",Math.round((100-vitality)/10)*.09):mixColor(base,"#68834e",Math.round(algae/10)*.045);
  const palette={
    body:aged, vein:mixColor(aged,"#b5c295",.30), stem:mixColor(aged,"#435741",.48),
    shadow:mixColor(aged,"#243234",.56),tip:mixColor(aged,"#b1cb7d",.27),
    root:mixColor(aged,"#8e8064",.48),petal:"#d4a3be",bark:mixColor(aged,"#a48460",.13),
  };
  const cache=[];
  return code=>{
    if(cache[code])return cache[code];
    const kind=SCENE_MATERIALS[Math.floor(code/SCENE_LEVELS)]??"body",light=(code%SCENE_LEVELS)/(SCENE_LEVELS-1);
    const shaded=mixColor("#1c2c2e",palette[kind],.28+.70*light);
    return cache[code]=mixColor("#14202b",mixColor(shaded,"#d3c4a0",Math.max(0,light-.75)*.36),.55+.45*illumination);
  };
}
