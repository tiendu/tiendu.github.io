import { WASTE_TTL } from "../nutrition.mjs";
import { PLANTS, DECOR, SPECIES, HOUR } from "../species.mjs";
import { clamp, quality } from "../model.mjs";
import { aquariumLight } from "../daylight.mjs";
import { fishArt, fishColors, substrateAt, sedimentMarks, algaeDeposit, biofilmDeposit, mixColor, monochromeColor } from "./art.mjs";

import { plantScenery, decorScenery, gravelScenery, sceneryColors } from "./scenery.mjs";
import { normalizeView, viewScaleFor } from "./view.mjs";
import { currentAt } from "./flow.mjs";
import { sceneryDepth } from "../layout.mjs";
import { seasonFor } from "../journal.mjs";
import { distantScenery } from "./backdrop.mjs";
import { waterParticles, surfaceRipple, cleaningFlecks } from "./effects.mjs";
import { RetainedPaint, GlyphMaskPainter } from "./paint.mjs";
import { waterPalette, waterRays, causticLevel, submergedColor } from "./water.mjs";

const MIRROR = { "<": ">", ">": "<", "[": "]", "]": "[", "(": ")", ")": "(", "{": "}", "}": "{", "/": "\\", "\\": "/", "'": "'" };
const WASTE_BROWN = "#d39a68";
const WASTE_DARK = "#a47652";

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function mirrorLine(line) {
  return [...line].reverse().map(c => MIRROR[c] || c).join("");
}


export class AsciiTank {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cells = [];
    this.fontFamily = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace';
    this.cols = 0;
    this.rows = 0;
    this.hits = [];
    this.sceneCache = new Map();
    this.retained=new RetainedPaint();
    this.maskPainter=new GlyphMaskPainter(canvas,this.ctx);
    this.shadeCache=new Map();
    this.ambientIdle=false;
    this.fishPaletteCache = new Map();
    this.renderCost=0;
    this.sceneDensity=1;
    this.viewMode="normal";
    this.normalViewScale=1;
    this.viewScale=1;
  }

  setViewMode(mode) {
    const next=normalizeView(mode);
    if(next===this.viewMode)return false;
    this.viewMode=next;
    this.viewScale=viewScaleFor(this.width,next);
    this.rootKey=null;
    return true;
  }

  resize() {
    if (!this.ctx) return false;
    const width = Math.round(this.canvas.clientWidth);
    const height = Math.round(this.canvas.clientHeight);
    if (!width || !height) return false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.width === width && this.height === height && this.dpr === dpr) return false;
    this.width = width; this.height = height; this.dpr = dpr;
    this.normalViewScale=viewScaleFor(width);
    this.viewScale=viewScaleFor(width,this.viewMode);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fontSize = Math.round(clamp(width / 76, 11, 15));
    this.ctx.font = this.fontSize + "px " + this.fontFamily;
    this.cellW = this.ctx.measureText("M").width;
    this.cellH = Math.round(this.fontSize * 1.16);
    this.cols = Math.max(1, Math.floor(width / this.cellW) - 2);
    this.rows = Math.max(1, Math.floor(height / this.cellH) - 1);
    this.left = (width - this.cols * this.cellW) / 2;
    this.top = (height - this.rows * this.cellH) / 2;
    this.cells = new Array(this.cols * this.rows);
    // Fine glyphs share exactly the same physical tank as the coarse scenery.
    // Fine rows are slightly tighter, preserving smooth curved surfaces.
    // A mobile font floor keeps single characters distinguishable.
    this.detailFontSize = Math.max(4.8, 5.7 / dpr, this.fontSize / 2.7);
    const density = this.fontSize / this.detailFontSize;
    this.detailCols = Math.max(1, Math.floor(this.cols * density));
    this.detailRows = Math.max(1, Math.floor(this.rows * density * 1.13));
    this.detailScaleX = this.detailCols / this.cols;
    this.detailScaleY = this.detailRows / this.rows;
    this.detailCellW = this.cols * this.cellW / this.detailCols;
    this.detailCellH = this.rows * this.cellH / this.detailRows;
    this.detailCells = new Array(this.detailCols * this.detailRows);
    this.detailCoverage = new Uint8Array(this.cells.length);
    this.protectedCoarse = new Uint8Array(this.cells.length);
    this.protectedFine = new Uint8Array(this.detailCells.length);
    this.sceneCache.clear();
    this.fishPaletteCache.clear();
    this.rootKey=null;
    this.retained.reset();this.maskPainter.reset();this.shadeCache.clear();this.backgroundKey=null;
    this.sceneGrid = {cols:this.detailCols,rows:this.detailRows,sx:this.detailScaleX,sy:this.detailScaleY,
      aspect:this.detailCellH/this.detailCellW};
    this.detailToCoarse = new Int32Array(this.detailCells.length);
    this.coarseDetails = Array.from({ length: this.cells.length }, () => []);
    for (let dy = 0; dy < this.detailRows; dy++) for (let dx = 0; dx < this.detailCols; dx++) {
      const index = dy * this.detailCols + dx;
      const coarse = Math.floor((dy + 0.5) / this.detailScaleY) * this.cols + Math.floor((dx + 0.5) / this.detailScaleX);
      this.detailToCoarse[index] = coarse;
      this.coarseDetails[coarse].push(index);
    }
    return true;
  }

  put(x, y, text, color) {
    x = Math.round(x); y = Math.round(y);
    if (y < 0 || y >= this.rows) return;
    for (const char of text) {
      if (char !== " " && x >= 0 && x < this.cols) {
        const index = y * this.cols + x;
        if (!this.respectFish || !this.protectedCoarse[index]) {
          if (this.detailCoverage[index]) {
            for (const fine of this.coarseDetails[index]) { this.detailCells[fine] = undefined; this.protectedFine[fine] = 0; }
            this.detailCoverage[index] = 0;
            this.protectedCoarse[index] = 0;
          }
          this.cells[index] = { char, color };
        }
      }
      x++;
    }
  }

  putDetail(x, y, char, color, protect = false) {
    this.putFineCell(x,y,{char,color},protect);
  }

  putFineCell(x,y,cell,protect=false) {
    if (cell.char === " " || x < 0 || x >= this.detailCols || y < 0 || y >= this.detailRows) return;
    const index = y * this.detailCols + x;
    if (this.respectFish && this.protectedFine[index]) return;
    const coarse = this.detailToCoarse[index];
    this.cells[coarse] = undefined;
    if (!this.detailCells[index]) this.detailCoverage[coarse]++;
    this.detailCells[index] = cell;
    if (protect) { this.protectedFine[index] = 1; this.protectedCoarse[coarse] = 1; }
  }

  detailSprite(x, y, art, color, flip, fish, protect) {
    const water=this.sceneLight;
    const z=Math.round((this.spriteZ??.65)*8)/8;
    const lightSlot=water?causticLevel((x+art.width/2)/this.detailCols,(y+art.height/2)/this.detailRows,this.sceneTime,water.level,water.haze):0;
    const key=[fish.id,fish.species,fish.rare,color,z,lightSlot,this.lightKey].join(":");
    let palette=this.fishPaletteCache.get(key);
    if(!palette){
      const basePalette=fishColors(fish,color),cache=[];
      palette=code=>cache[code]??(cache[code]=water?submergedColor(basePalette(code),z,lightSlot,water,true):basePalette(code));
      if(this.fishPaletteCache.size>=256)this.fishPaletteCache.delete(this.fishPaletteCache.keys().next().value);
      this.fishPaletteCache.set(key,palette);
    }
    for (let i = 0; i < art.height; i++) {
      const line = art.lines[i].padEnd(art.width, " ");
      const display = flip ? mirrorLine(line) : line;
      for (let j = 0; j < display.length; j++) {
        if (display[j] === " ") continue;
        const sourceX = flip ? art.width - j - 1 : j;
        this.putDetail(x + j, y + i, display[j],
          palette(art.materials[i][sourceX]), protect);
      }
    }
  }

  beginCleanWave(time) { this.cleanStarted = time; this.cleanHaze=this.water?.haze; }
  beginFeedRipple(x,time) {this.feedRipple={x:clamp(x),time};}

  // Cache colored static scenery and slowly deforming plant layers.
  // A draw reuses immutable cells, not freshly allocated geometry or palettes.
  sceneMarks(id,key,build) {
    const cached=this.sceneCache.get(id);
    if(cached?.key===key)return cached.marks;
    if(this.sceneCache.size>=96&&!this.sceneCache.has(id))this.sceneCache.delete(this.sceneCache.keys().next().value);
    const marks=build();this.sceneCache.set(id,{key,marks});return marks;
  }

  paintScene(marks) {
    for(const m of marks)this.putFineCell(m.x,m.y,m.cell);
  }

  sceneShade(base, depth, options, slot) {
    const pal=sceneryColors(base,this.sceneLight.level,options), water=this.sceneLight, cache=[];
    return code=>cache[code]??(cache[code]=submergedColor(pal(code),depth,slot,water));
  }

  // Epiphytes root on the visible upper surface of nearby hardscape.
  // Only rendering anchors change, never the saved plant x coordinate.
  rootAnchor(plant) {
    if(!["moss","anubias","fern"].includes(plant.species))return null;
    return this.rootAnchors?.get(plant.id)??null;
  }

  plantDepth(plant) {return this.rootAnchor(plant)? .51 : sceneryDepth(plant,PLANTS[plant.species].layer==="surface");}

  // Scale the actual ASCII geometry, not the canvas or world coordinates.
  // Use the identical hardscape grid for roots and the visible decoration.
  decorGrid(item) {
    const scale=clamp(.50+.35*this.viewScale,.68,1.06);
    const {sx,sy}=this.sceneGrid;
    return {...this.sceneGrid,sx:sx*scale*(item.species==="wood"?.96:1),
      sy:sy*scale*(item.species==="cave"?.94:1)};
  }

  plantGrid(plant,z,floating) {
    const {sx,sy}=this.sceneGrid,view=clamp(.60+.40*this.viewScale,.78,1.16);
    const tall=["vallisneria","fern","ludwigia","rotala"].includes(plant.species);
    const widthScale=floating?view:(z<.30?.76:z>.65?.91:.87)*view;
    const heightScale=floating?view:tall?(z<.30?1.02:z>.65?.77:.90)*view:
      (plant.species==="grass"?(z>.65?.68:.82):z<.30?.82:z>.65?.84:.90)*view;
    return {...this.sceneGrid,sx:sx*widthScale,sy:sy*heightScale,
      rows:floating?this.detailRows:Math.round(this.detailRows*heightScale)};
  }

  assembleRoots(state) {
    const {sx,sy}=this.sceneGrid;
    const rootKey=[this.detailCols,this.detailRows,this.terrainSeed,this.viewScale,...state.decor.map(d=>[d.id,d.species,d.x,d.seed].join(":")),"|",...state.plants.map(p=>[p.id,p.species,p.x].join(":"))].join(";");
    if(this.rootKey===rootKey)return;
    this.rootKey=rootKey;
    const beds=state.decor.map(d=>{
      const x=Math.round(d.x*(this.detailCols-1)),base=Math.floor(this.ground(x/sx)*sy);
      const tops=new Map();
      for(const m of decorScenery(d,this.decorGrid(d))){
        if(!tops.has(m.x)||tops.get(m.x)>m.y)tops.set(m.x,m.y);
      }
      return {x,base,tops};
    });
    this.rootAnchors=new Map();
    for(const p of state.plants){
      if(!["moss","anubias","fern"].includes(p.species))continue;
      const x=Math.round(p.x*(this.detailCols-1));
      let best=null;
      for(const d of beds){
        const offset=x-d.x;
        for(let dx=-2;dx<=2;dx++){
          const h=d.tops.get(offset+dx);
          if(h===undefined||h>-2)continue;
          if(!best||Math.abs(dx)<best.distance)best={base:d.base+h+1,distance:Math.abs(dx)};
        }
      }
      if(best)this.rootAnchors.set(p.id,best.base);
    }
  }

  plant(plant, time) {
    const {sx,sy}=this.sceneGrid,def=PLANTS[plant.species],floating=def.layer==="surface";
    const z=this.plantDepth(plant);
    const cx=Math.round(plant.x*(this.detailCols-1));
    const base=floating?Math.round(sy*1.50):(this.rootAnchor(plant)??Math.floor(this.ground(cx/sx)*sy)-1);
    const vitality=Math.round((plant.vitality??100)/10)*10;
    const rate=this.sceneDensity<.7||this.ambientIdle?2.5:4;
    const pose=Math.floor(time*rate)/rate;
    // Distant plants are smaller and less prominent; surface roots keep
    // their real attachment point. Scale growth geometry before placement.
    const g=this.plantGrid(plant,z,floating);
    const slot=causticLevel(plant.x,base/this.detailRows,this.sceneTime,this.sceneLight.level,this.sceneLight.haze);
    const showBloom=plant.species==="lily"&&plant.bloomed===true&&this.sceneLight.level>.28&&vitality>=65;
    const key=[plant.species,plant.seed,cx,base,this.viewScale,showBloom,Math.round(plant.growth*16),vitality,this.lightKey,slot,this.sceneDensity].join(":");
    const marks=this.sceneMarks("plant:"+plant.id,key,()=>{
      const shape=plantScenery({...plant,showBloom},g);
      const palette=this.sceneShade(def.color,z,{plant:true,vitality},slot);
      const wilt=this.sceneShade("#b4a15e",z,{plant:true,vitality:75},slot);
      const result=[];
      for(const m of shape){
        if(this.sceneDensity<1&&".,:;+".includes(m.char)&&hash(m.x*13+m.y*43+plant.seed)<1-this.sceneDensity)continue;
        const aging=hash(m.x*23+m.y*89+plant.seed*47);
        if(vitality<40&&aging>(.82+vitality*.003)&&".,:;".includes(m.char))continue;
        const withered=vitality<65&&aging>(.65+vitality*.0035);
        result.push({x:m.x,y:m.y,cell:{char:m.char,color:withered?wilt(m.code):palette(m.code)}});
      }
      return result;
    });
    const warped=this.sceneMarks("plant-pose:"+plant.id,key+":"+pose,()=>{
      const flow=currentAt(plant.x,.5,pose).x*53, phase=plant.seed*9;
      const rows=new Map(), drift=floating&&plant.species!=="lily"?Math.round(Math.sin(pose*.18+phase)*sx*.9):0;
      const bob=floating&&plant.species!=="lily"?Math.round(Math.sin(pose*.42+phase)*.60):0;
      const result=[];
      for(const m of marks){
        if(!rows.has(m.y)){
          const distance=floating?Math.abs(m.y):Math.max(0,-m.y);
          rows.set(m.y,Math.min(2.5,distance*.045)*(Math.sin(pose*.62+phase+distance*.072)+flow));
        }
        // Different branches bend differently; true roots remain fixed.
        const distance=Math.abs(m.y),flex=Math.min(1.15,distance*.035)*Math.sin(pose*.83+m.x*.17+phase);
        const stemLength=Math.max(1,Math.floor(this.ground(cx/sx)*sy)-base);
        const anchor=plant.species==="lily"?Math.max(0,1-Math.max(0,m.y)/stemLength):1;
        result.push({x:cx+m.x+Math.round((rows.get(m.y)+flex+drift)*anchor),y:base+m.y+bob,cell:m.cell});
      }
      return result;
    });
    this.paintScene(warped);
  }

  ground(x) { return substrateAt(x,this.cols,this.rows,this.terrainSeed||0); }

  decor(item, algae=0, biofilm=0) {
    const {sx,sy}=this.sceneGrid, z=sceneryDepth(item,false,true);
    const cx=Math.round(item.x*(this.detailCols-1)), base=Math.floor(this.ground(cx/sx)*sy);
    const slot=causticLevel(item.x,base/this.detailRows,this.sceneTime,this.sceneLight.level,this.sceneLight.haze);
    const level=Math.round(algae/10)*10, film=Math.round(biofilm/10)*10;
    const key=[item.species,item.seed,cx,base,this.viewScale,level,film,this.lightKey,slot,this.sceneDensity].join(":");
    this.paintScene(this.sceneMarks("decor:"+item.id,key,()=>{
      const shape=decorScenery(item,this.decorGrid(item));
      const palette=this.sceneShade(DECOR[item.species].color,z,{algae:level},slot);
      const green=this.sceneShade("#779751",z,{},slot), filmShade=this.sceneShade("#789e87",z,{},slot), marks=[];
      for(const m of shape){
        if(this.sceneDensity<1&&".,:;".includes(m.char)&&hash(m.x*17+m.y*31+item.seed)<1-this.sceneDensity)continue;
        const patch=Math.sin(m.x*.27+item.seed*7)*Math.cos(m.y*.42+m.x*.13);
        const covered=level>8&&patch>.68-level*.006&&hash(m.x*27+m.y*53+item.seed)<level*.009;
        marks.push({x:cx+m.x,y:base+m.y,cell:{char:covered?(m.char==="."?":":m.char):m.char,color:covered?green(m.code):film>12&&m.y<0&&hash(m.x*19+m.y*91+item.seed)<film*.006?filmShade(m.code):palette(m.code)}});
      }
      return marks;
    }));
  }

  substrate(state) {
    const key=[this.terrainSeed,this.lightKey,this.sceneDensity,Math.floor(this.sceneTime*.45),state.decor.map(d=>d.x).join(",")].join(":");
    this.paintScene(this.sceneMarks("bed",key,()=>{
      const shape=gravelScenery(this.sceneGrid,this.terrainSeed,x=>this.ground(x));
      const palettes=Array.from({length:4},(_,slot)=>this.sceneShade("#8a7d65",.58,{},slot));
      const marks=[], points=state.decor.map(d=>Math.round(d.x*(this.detailCols-1)));
      for(const m of shape){
        const d=m.y-Math.floor(this.ground(m.x/this.detailScaleX)*this.detailScaleY);
        if(this.sceneDensity<1&&d>1&&hash(m.x*123+m.y*29)<1-this.sceneDensity)continue;
        const shadow=points.some(x=>Math.abs(m.x-x)<this.detailScaleX*3)&&d<3;
        const slot=shadow?0:causticLevel(m.x/this.detailCols,m.y/this.detailRows,this.sceneTime,this.sceneLight.level,this.sceneLight.haze);
        const code=shadow?Math.floor(m.code/8)*8+Math.max(0,m.code%8-2):m.code;
        marks.push({x:m.x,y:m.y,cell:{char:m.char,color:palettes[slot](code)}});
      }
      return marks;
    }));
  }

  // Cast a soft, glyph-only contact shadow over existing bed marks. Paint
  // before waste/food/algae/roots so no biological cue is hidden by a shadow.
  contactShadows(state,motion,now) {
    const shades=new Map();
    for(const fish of state.fish) {
      const p=motion.fish.get(fish.id);
      if(!p||p.y<.72)continue;
      const art=fishArt(fish,{...p,viewScale:this.viewScale},now);
      const cx=Math.round(p.x*(this.detailCols-1));
      const radius=Math.max(2,Math.round(art.width*.46));
      const strength=clamp((p.y-.72)/.22)*(.18+.25*(p.z??.5));
      for(let dx=-radius;dx<=radius;dx++){
        const x=cx+dx;if(x<0||x>=this.detailCols)continue;
        const y=Math.floor(this.ground(x/this.detailScaleX)*this.detailScaleY);
        for(let dy=0;dy<3;dy++){
          const index=(y+dy)*this.detailCols+x,cell=this.detailCells[index];
          if(!cell)continue;
          const amount=Math.round(strength*(1-Math.abs(dx)/(radius+1))*(1-dy/3)*8)/8;
          if(amount<=0)continue;
          const key=cell.color+":"+amount;
          if(!shades.has(key))shades.set(key,mixColor(cell.color,this.water.bed,amount));
          this.detailCells[index]={char:cell.char,color:shades.get(key)};
        }
      }
    }
  }

  // A budget reduces low-contrast scenery detail, never fish, food or
  // ecological cues. Recover gradually instead of oscillating at a threshold.
  adaptRenderCost(ms) {
    if(!Number.isFinite(ms)||ms<0)return;
    this.renderCost=this.renderCost?this.renderCost*.90+ms*.10:ms;
    const target=this.width<600?29:15;
    if(this.renderCost>target*1.75)this.sceneDensity=.48;
    else if(this.renderCost>target*1.12&&this.sceneDensity>.68)this.sceneDensity=.68;
    else if(this.renderCost<target*.66){
      this.recoveryFrames=(this.recoveryFrames??0)+1;
      if(this.recoveryFrames>=25){this.sceneDensity=this.sceneDensity<.68?.68:1;this.recoveryFrames=0;}
      return;
    }
    this.recoveryFrames=0;
  }
  frameInterval() {
    const base=this.ambientIdle?80:this.width<600?1000/30:1000/60;
    return Math.max(base,Math.min(125,this.renderCost*1.2));
  }

  draw(state, motion, selectedId = null, placement = false, now = Date.now()) {
    this.resize();
    if (!this.ctx || !this.cols || !this.rows) return;
    this.cells.fill(undefined);
    this.detailCells.fill(undefined);
    this.detailCoverage.fill(0);
    this.protectedCoarse.fill(0);
    this.protectedFine.fill(0);
    this.respectFish = false;
    this.hits = [];
    const t = motion.elapsed;
    if(this.lastSceneT>t||this.lastCreatedAt!==undefined&&this.lastCreatedAt!==state.createdAt){
      this.cleanStarted=null;this.cleanHaze=null;this.feedRipple=null;
    }
    this.lastSceneT=t;this.lastCreatedAt=state.createdAt;
    const water = quality(state);
    const light = {...aquariumLight(state, now),season:seasonFor(state,now)};
    const targetHaze=clamp((100-water)/125+(state.ecology.glass||0)/160,0,.85);
    const cleanProgress=Number.isFinite(this.cleanStarted)?clamp((t-this.cleanStarted)/1.6):1;
    const haze=Number.isFinite(this.cleanHaze)&&cleanProgress<1
      ? this.cleanHaze+(targetHaze-this.cleanHaze)*cleanProgress : targetHaze;
    const illumination = light.level * (1 - haze * 0.36);
    this.sceneryIllumination = illumination;
    this.sceneTime=Math.floor(t*2)/2;
    this.water=waterPalette(light,haze);
    const binLight=Math.round(light.level*8)/8,binHaze=Math.round(haze*8)/8;
    this.sceneLight=waterPalette({...light,level:binLight},binHaze);
    this.lightKey=[light.phase,light.season,binLight,binHaze].join(":");
    this.terrainSeed = (Math.floor(state.createdAt / 1000) % 101) / 11;
    this.assembleRoots(state);
    const ctx = this.ctx;
    const tint = state.monochrome ? monochromeColor : color => color;
    const backgroundWater=waterPalette({...light,level:Math.round(light.level*64)/64},Math.round(haze*64)/64);
    const backgroundKey=[this.width,this.height,this.dpr,state.monochrome,backgroundWater.top,backgroundWater.mid,backgroundWater.bed].join(":");
    if(this.backgroundKey!==backgroundKey){
      this.backgroundKey=backgroundKey;this.gradient=ctx.createLinearGradient(0,0,0,this.height);
      this.gradient.addColorStop(0,tint(backgroundWater.top));this.gradient.addColorStop(.52,tint(backgroundWater.mid));this.gradient.addColorStop(1,tint(backgroundWater.bed));
    }

    const background=this.sceneMarks("backdrop",[state.createdAt,this.cols,this.rows,this.lightKey].join(":"),()=>distantScenery(state,this.cols,this.rows,this.sceneLight));
    for(const m of background)this.put(m.x,m.y,m.char,m.color);
    // Stable material colors and slow depth-dependent drift.
    for(const m of waterParticles(this.cols,this.rows,t,this.sceneLight,this.sceneDensity))this.put(m.x,m.y,m.char,m.color);

    const rays=this.sceneMarks("rays",[this.lightKey,this.sceneTime].join(":"),()=>waterRays(this.cols,this.rows,this.sceneTime,this.sceneLight));
    for(const m of rays)this.put(m.x,m.y,m.char,m.color);
    // Fine waterline, deliberately sparse enough to leave the open water calm.
    const ripple=mixColor(this.sceneLight.mid,this.sceneLight.beam,.27+binLight*(1-binHaze*.36)*.39);
    const rippleSoft=mixColor(this.sceneLight.mid,ripple,.56),rippleFaint=mixColor(this.sceneLight.mid,ripple,.35);
    for(let x=0;x<this.detailCols;x++){
      const wave=Math.sin(x*.24+t*.8)+.35*Math.sin(x*.52-t*.62);
      const y=Math.max(0,Math.round(this.detailScaleY*.22+wave*.40));
      const chr=wave>.40?"~":wave<-.65?"-":x%3===0?".":"-";
      this.putDetail(x,y,chr,ripple);
      if(wave>.65&&x%3===0)this.putDetail(x,y+1,"-",rippleSoft);
      if(illumination>.35&&wave>.82&&x%5===0)this.putDetail(x,y+2,".",rippleFaint);
    }
    if(this.feedRipple){
      const age=t-this.feedRipple.time;
      for(const m of surfaceRipple(this.feedRipple.x,age,this.detailCols,this.detailRows))
        this.putDetail(m.x,m.y,m.char,mixColor(this.water.mid,this.water.beam,m.strength));
      if(age>2.2)this.feedRipple=null;
    }
    this.substrate(state);
    this.contactShadows(state,motion,now);
    // Leaf litter is a secondary, restrained cue to the existing detritus
    // pool. It cannot add waste or grant a second feeding event.
    const litter=Math.min(6,Math.floor(state.ecology.detritus/12));
    for(let i=0;i<litter;i++){
      const x=Math.floor(hash(i*79+this.terrainSeed)*this.detailCols);
      const y=Math.floor(this.ground(x/this.detailScaleX)*this.detailScaleY)+1;
      for(const [dx,dy,char] of [[-1,0,"/"],[0,0,"="],[1,0,"\\"]])this.putDetail(x+dx,y+dy,char,"#806b47");
    }
    // Sediment is reconstructed from the saved detritus pool, not from a
    // running particle counter. Dirt stays in place as it accumulates, shrinks
    // when cleaned or grazed, and remains visible after an offline reload.
    const detritus = clamp(state.ecology.detritus, 0, 100);
    for (let x = 0; x < this.cols; x++) {
      const ground = this.ground(x);
      if (motion.isGrazed("detritus", x / Math.max(1, this.cols - 1))) continue;
      const marks = sedimentMarks(x, detritus, this.terrainSeed);
      if (marks.top) this.put(x, ground, marks.top, WASTE_BROWN);
      if (marks.buried) this.put(x, ground + 1, marks.buried, WASTE_DARK);
      if (marks.above) this.put(x, ground - 1, marks.above, WASTE_BROWN);
    }
    for(let x=0;x<this.cols;x++){
      const mark=biofilmDeposit(x,state.ecology.biofilm,this.terrainSeed);
      const y=this.ground(x)-1;
      if(mark&&!motion.isGrazed("biofilm",x/Math.max(1,this.cols-1))&&!this.cells[y*this.cols+x]&&!this.detailCoverage[y*this.cols+x])this.put(x,y,mark,"#709b83");
    }
    for (const particle of motion.waste) {
      const x = Math.round(particle.x * (this.cols - 1));
      const y = Math.min(this.ground(x) - 1, Math.round(particle.y * (this.rows - 1)));
      // Food is bright gold; its decayed crumbs and fish waste are brown.
      // Plants, decorations, and fish are drawn on top, not obscured by it.
      if(particle.resting>0&&motion.isGrazed("detritus",particle.x))continue;
      const fade=clamp(((particle.age??0)/WASTE_TTL-.42)/.58);
      const color=fade>.4?mixColor(WASTE_DARK,"#645648",fade*.85):particle.resting>0?WASTE_DARK:WASTE_BROWN;
      const char=fade>.65||particle.mass<.06?".":particle.kind==="food"?",":particle.seed%3===0?":":";";
      this.put(x,y,char,color);
    }
    const surface=state.plants.filter(p=>PLANTS[p.species].layer==="surface");
    const rooted=state.plants.filter(p=>PLANTS[p.species].layer==="bottom");
    // Rear leaves and surface pads are behind far swimmers. Middle rocks
    // and plants, then foreground leaves, are interleaved by depth.
    for(const p of [...surface,...rooted.filter(p=>this.plantDepth(p)<.30)])this.plant(p,t);
    for(const p of surface){
      const drift=p.species==="lily"?0:Math.round(Math.sin(t*.18+p.seed*9)*this.detailScaleX*.9);
      const x=Math.round(p.x*this.detailCols)+drift,r=Math.round((2+p.growth*3)*this.detailScaleX*clamp(.60+.40*this.viewScale,.78,1.16));
      const y=Math.round(this.detailScaleY*1.3);
      for(let dx=-r;dx<=r;dx++){
        const flicker=Math.sin(dx*.51+t*.7+p.seed*9);
        if(flicker>.65&&hash(dx*37+p.seed*19)>.25)this.putDetail(x+dx,y-1,"-",mixColor(this.water.mid,ripple,.54));
      }
    }
    const algae = state.ecology.algae;
    // Stable little deposits grow denser as the underlying pools accumulate.
    // Preserve plant/fish outlines; deposits live on the substrate.
    for (let x = 0; x < this.cols; x++) {
      const ground = this.ground(x);
      if (motion.isGrazed("algae", x / Math.max(1, this.cols - 1))) continue;
      const chance = hash(x * 1.21 + this.terrainSeed * 317);
      const mark = algaeDeposit(x, algae, this.terrainSeed);
      if (mark) {
        this.put(x, ground, mark, "#769c52");
        if (algae > 55 && chance < (algae - 55) / 100 && !this.cells[(ground - 1) * this.cols + x] && !this.detailCoverage[(ground - 1) * this.cols + x]) {
          this.put(x, ground - 1, "'", "#649344");
        }
      }
    }

    for (let i = 0; i < 14; i++) {
      const progress=(hash(i+10)+t*(.028+hash(i+40)*.025))%1;
      const x=Math.round((i%2?.06:.92)*this.detailCols+Math.sin(progress*10+i)*this.detailScaleX*1.3);
      const y=Math.round((1-progress)*(this.detailRows-this.detailScaleY*5)+this.detailScaleY*2);
      const chr=progress>.82?"O":progress>.43?"o":progress>.18?".":"'";
      this.putDetail(x,y,chr,mixColor(this.sceneLight.mid,this.sceneLight.beam,.18+Math.round(progress*8)/8*.31));
      if(progress>.86)this.putDetail(x-1,y-1,".",mixColor(this.sceneLight.mid,this.sceneLight.beam,.25));
    }

    // Healthy mature plants pearl in daylight. No oxygen accounting here.
    if(light.level>.60&&state.ecology.oxygen>50)for(const p of rooted){
      if(p.growth<.70||p.vitality<65)continue;
      const progress=(hash(p.seed*191)+t*.065)%1;
      const x=Math.round(p.x*this.detailCols+Math.sin(progress*6+p.seed*9)*2);
      const y=Math.round(this.ground(x/this.detailScaleX)*this.detailScaleY-progress*this.detailRows*.55-Math.round(p.growth*this.detailScaleY*3));
      this.putDetail(x,y,progress>.6?"o":".",mixColor(this.sceneLight.mid,this.sceneLight.beam,.38));
    }


    // Avoid overlapping glyph silhouettes when fish pass one another on the
    // narrow mobile grid. The bounded presentation offset leaves simulation
    // positions unchanged, and hit testing follows the displayed sprite.
    for (const body of state.carcasses) {
      const x = Math.round(body.x * (this.cols - 1));
      const bottom = this.ground(x) - 1, start = clamp(Math.round((body.y ?? 0.6) * this.rows), 2, bottom);
      const y = Math.round(start + (bottom - start) * clamp((now - body.deathAt) / HOUR));
      const color = mixColor("#333e36", "#a39c85", Math.min(1, body.mass / (3 + SPECIES[body.species].load * 2)));
      const line = (body.species==="snail"||body.species==="ramshorn")?"(@)_":body.species==="clam"?"(==)":body.mass > 1.7 ? "><==x>" : "..:";
      const display = body.dir < 0 ? mirrorLine(line) : line;
      const dx = Math.round(x * this.detailScaleX - line.length / 2);
      const dy = Math.round(y * this.detailScaleY);
      for (let j = 0; j < display.length; j++) this.putDetail(dx + j, dy, display[j], color);
    }
    for (const brood of state.broods) {
      if (brood.kind !== "eggs") continue;
      const x = Math.round(brood.x * (this.cols - 1)), y = Math.min(this.ground(x) - 1, Math.round(brood.y * this.rows));
      const dx=Math.round(x*this.detailScaleX),dy=Math.round(y*this.detailScaleY);
      const n=Math.min(12,brood.count+1);
      for(let i=0;i<n;i++)this.putDetail(dx+(i%4)-2,dy+Math.floor(i/4),"o",i%2?"#c9bc88":"#938c68");
    }
    const occupied = [];
    const sx = this.detailScaleX, sy = this.detailScaleY;
    const ordered = [...state.fish].sort((a, b) => (a.id === selectedId) - (b.id === selectedId) || (motion.fish.get(a.id)?.z ?? 0.5) - (motion.fish.get(b.id)?.z ?? 0.5));
    const top = Math.ceil(2 * sy);
    const bottomAt = (x, w) => Math.floor(Math.min(this.ground(x / sx), this.ground((x + w / 2) / sx), this.ground((x + w - 1) / sx)) * sy);
    const fitSprite = (x, y, w, h,z) => {
      const overlap = (px, py) => occupied.reduce((sum, r) => Math.abs(r.z-z)>.25?sum:sum +
        Math.max(0, Math.min(px + w + 1, r.x + r.w + 1) - Math.max(px, r.x)) *
        Math.max(0, Math.min(py + h, r.y + r.h) - Math.max(py, r.y)), 0);
      const bounded = (dx, dy) => {
        const px = clamp(x + dx, 0, Math.max(0, this.detailCols - w));
        return { x: px, y: clamp(y + dy, top, Math.max(top, bottomAt(px, w) - h)) };
      };
      let best = bounded(0, 0), score = overlap(best.x, best.y);
      if (score === 0) return best;
      for (let d = 1; d <= Math.ceil(1.4 * Math.max(sx, sy)); d++) {
        for (const [dx, dy] of [[0, -d], [0, d], [-d, 0], [d, 0], [-d, -d], [d, -d], [-d, d], [d, d]]) {
          const p = bounded(dx, dy), next = overlap(p.x, p.y);
          if (next === 0) return p;
          if (next < score) { best = p; score = next; }
        }
      }
      return best;
    };
    let middleDone=false,frontDone=false;
    const drawMiddle=()=>{
      if(middleDone)return;middleDone=true;
      for(const item of state.decor)this.decor(item,state.ecology.algae,state.ecology.biofilm);
      for(const p of rooted)if(this.plantDepth(p)>=.30&&this.plantDepth(p)<.65)this.plant(p,t);
    };
    const drawFront=()=>{
      if(frontDone)return;frontDone=true;drawMiddle();
      for(const p of rooted)if(this.plantDepth(p)>=.65)this.plant(p,t);
    };
    for (const f of ordered) {
      const pos = motion.fish.get(f.id);
      if (!pos) continue;
      const z=pos.z??.5;
      if(z>=.48||f.id===selectedId)drawMiddle();
      if(z>=.73||f.id===selectedId)drawFront();
      this.spriteZ=f.id===selectedId?Math.max(.75,z):z;
      const art = fishArt(f, {...pos,viewScale:this.viewScale}, now);
      const { width, height } = art;
      const baseX = Math.round(pos.x * (this.detailCols - 1) - width / 2);
      const baseY = Math.round(pos.y * (this.detailRows - 1) - height / 2);
      const { x, y } = fitSprite(baseX, baseY, width, height,z);
      occupied.push({ x, y, w: width, h: height,z });
      const baseColor = f.rare === "golden" ? "#e3c576" : f.rare === "albino" ? "#e4d5c5" : art.color;
      const faded = mixColor(baseColor, "#777e6b", Math.round((100 - f.health) / 10) * 0.085);
      const color = mixColor(faded, "#305758", Math.round((1 - (this.spriteZ ?? 0.5)) * 5) * 0.025 + binHaze * 0.15);
      const protect = f.id === selectedId || (pos.z ?? 0.5) >= 0.58;
      if (f.id === selectedId) {
        this.putDetail(x - 1, y + Math.floor(height / 2), "[", "#f9d6a3", true);
        this.putDetail(x + width, y + Math.floor(height / 2), "]", "#f9d6a3", true);
      }
      this.detailSprite(x, y, art, color, pos.dir < 0, f, protect);
      if (state.broods.some(b => b.kind === "carried" && b.motherId === f.id)) {
        const bx = x + Math.floor(width / 2);
        if (y + height < bottomAt(x, width)) for (let j = 0; j < 2; j++) this.putDetail(bx + j, y + height, "o", "#d3c58e", protect);
      }
      // The visible bounds get priority; a separate forgiving ~24px
      // region makes tiny fish accessible without stealing nearby fish taps.
      const core={x:x/sx,y:y/sy,w:width/sx,h:height/sy};
      const padX=Math.max(.65,(24/this.cellW-core.w)/2);
      const padY=Math.max(.65,(24/this.cellH-core.h)/2);
      const hx=Math.max(-1,core.x-padX),hy=Math.max(0,core.y-padY);
      this.hits.push({id:f.id,x:hx,y:hy,core,
        w:Math.min(this.cols+1,core.x+core.w+padX)-hx,
        h:Math.min(this.rows,core.y+core.h+padY)-hy});
    }

    drawMiddle();drawFront();
    this.spriteZ=null;
    this.respectFish=true;
    for (const [id, pellet] of motion.food) {
      // Fine glyphs, not coarse scenery cells: food no longer looks as
      // large as a shrimp. Keep the real pellet coordinate and color.
      const x=Math.round(pellet.x*(this.detailCols-1)),y=Math.round(pellet.y*(this.detailRows-1));
      const decaying=pellet.stage==="decaying",settled=pellet.stage==="settled";
      const char=decaying?(pellet.remaining<.35?".":","):settled?(id%3?"*":"+"):id%3===0?"+":id%3===1?"*":":";
      const color=decaying?mixColor("#9e7a52","#d4aa6a",pellet.remaining):settled?"#e2bd80":pellet.source?.sinking?"#d6a477":"#f6c07a";
      if(!this.detailCells[y*this.detailCols+x])this.putDetail(x,y,char,color);
      else if(settled&&!this.detailCells[(y-1)*this.detailCols+x])this.putDetail(x,y-1,char,color);
    }

    // A stable, patchy ASCII film forms on the glass rather than replacing
    // every glyph. Selected fish and the cleaning wave stay legible.
    const glass = state.ecology.glass || 0;
    if (glass > 9) for (let y = 1; y < this.rows - 2; y++) {
      for (let x = 0; x < this.cols; x++) {
        const edge = 1 - Math.min(x, this.cols - x - 1) / Math.max(1, this.cols / 2);
        const patch = Math.sin(x * 0.20 + Math.cos(y * 0.31) * 2) * Math.cos(y * 0.32 + x * 0.06);
        const density = (glass - 9) / 100 * (0.12 + edge * 0.22 + Math.max(0, patch) * 0.28);
        if (hash(x * 73 + y * 251) >= density) continue;
        const index = y * this.cols + x;
        if(this.detailCoverage[index]){
          if(glass>55){const dx=Math.floor((x+.5)*sx),dy=Math.floor((y+.5)*sy);this.putDetail(dx,dy,".",mixColor("#34492b","#6b8540",glass/130));}
          continue;
        }
        if(this.cells[index]&&(this.protectedCoarse[index]||glass<55))continue;
        this.put(x, y, glass > 62 && patch > 0.5 ? ";" : ".", mixColor("#34492b", "#6b8540", glass / 130));
      }
    }
    if(Number.isFinite(this.cleanStarted)){
      for(const m of cleaningFlecks(cleanProgress,this.detailCols,this.detailRows,this.terrainSeed))
        if(!this.detailCells[m.y*this.detailCols+m.x])this.putDetail(m.x,m.y,m.char,mixColor(this.water.mid,this.water.beam,m.strength));
    }
    this.respectFish = false;
    if (Number.isFinite(this.cleanStarted)) {
      const progress = (t - this.cleanStarted) / 1.6;
      if (progress >= 0 && progress < 1) {
        const row = Math.round(progress * (this.rows - 2));
        this.respectFish=true;
        for (let x = 0; x < this.cols; x += 2) this.put(x, row + Math.round(Math.sin(x * 0.32 + progress * 6)), "~", mixColor(this.water.mid,"#8cc4b7",.8*(1-progress)+.12));
        this.respectFish=false;
      }
    }

    ctx.textBaseline="middle";
    const quantized=Math.round(illumination*16)/16;
    const colorTransform=brightness=>{
      const key=[state.monochrome,brightness].join(":");
      let shades=this.shadeCache.get(key);
      if(!shades){
        if(this.shadeCache.size>=4)this.shadeCache.delete(this.shadeCache.keys().next().value);
        shades=new Map();this.shadeCache.set(key,shades);
      }
      return color=>{
        if(shades.size>=4096)shades.clear();
        if(!shades.has(color))shades.set(color,tint(mixColor("#152032",color,brightness)));
        return shades.get(color);
      };
    };
    const layers=[
      {cells:this.cells,cols:this.cols,cellW:this.cellW,cellH:this.cellH,font:this.fontSize,weight:400,color:colorTransform(.52+quantized*.48)},
      {cells:this.detailCells,cols:this.detailCols,cellW:this.detailCellW,cellH:this.detailCellH,font:this.detailFontSize,weight:600,color:colorTransform(.90+quantized*.10)},
    ];
    const clipped=typeof ctx.save==="function"&&typeof ctx.clip==="function"&&typeof ctx.restore==="function"&&typeof ctx.rect==="function"&&typeof ctx.beginPath==="function";
    const paintKey=[backgroundKey,quantized,this.fontFamily].join(":");
    const regions=this.retained.regions(layers,this.width,this.height,this.left,this.top,paintKey,!clipped);
    if(!regions.length)return;
    if(this.maskPainter.paint(layers,this.width,this.height,this.dpr,this.left,this.top,this.fontFamily,backgroundKey,
      [tint(backgroundWater.top),tint(backgroundWater.mid),tint(backgroundWater.bed)],regions)){
      this.retained.stats.glyphs=this.maskPainter.stats.glyphs;
      this.usedMasks=true;return;
    }
    // When a device cannot use the pixel buffer, repaint once with the
    // standards-only Canvas2D path and retain subsequent dirty regions.
    if(this.usedMasks){this.usedMasks=false;this.retained.reset();regions.splice(0,regions.length,{x:0,y:0,w:this.width,h:this.height,full:true});}
    for(const r of regions){
      ctx.setTransform?.(this.dpr,0,0,this.dpr,0,0);
      if(!r.full){ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();}
      ctx.fillStyle=this.gradient;ctx.fillRect(r.x,r.y,r.w,r.h);
      // Direct drawing groups ink changes, and clips only when the dirty
        // area is small. It is also the fallback on minimal canvas contexts.
        for(const layer of layers){
          const {cells,cols,cellW,cellH,font,weight,color}=layer,pad=Math.ceil(font*.75+1);
          ctx.font=weight+" "+font+"px "+this.fontFamily;ctx.textAlign="center";ctx.textBaseline="middle";
          const startX=Math.max(0,Math.floor((r.x-this.left-pad)/cellW)),endX=Math.min(cols-1,Math.floor((r.x+r.w-this.left+pad)/cellW));
          const startY=Math.max(0,Math.floor((r.y-this.top-pad)/cellH)),endY=Math.min(cells.length/cols-1,Math.floor((r.y+r.h-this.top+pad)/cellH));
          const groups=new Map();
          for(let y=startY;y<=endY;y++)for(let x=startX;x<=endX;x++){
            const index=y*cols+x,cell=cells[index];if(!cell)continue;
            if(!groups.has(cell.color))groups.set(cell.color,[]);
            groups.get(cell.color).push(index);
          }
          for(const [shade,indices] of groups){
            ctx.fillStyle=color(shade);
            for(const index of indices){
              this.retained.stats.glyphs++;
              ctx.fillText(cells[index].char,this.left+(index%cols+.5)*cellW,this.top+(Math.floor(index/cols)+.5)*cellH);
            }
          }
        }
      if(!r.full)ctx.restore();
    }
    ctx.setTransform?.(this.dpr,0,0,this.dpr,0,0);
  }

  coordinates(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / Math.max(rect.width, 1)),
      y: clamp((event.clientY - rect.top) / Math.max(rect.height, 1)),
      col: (event.clientX - rect.left - this.left) / this.cellW,
      row: (event.clientY - rect.top - this.top) / this.cellH,
    };
  }

  hit(event) {
    const { col, row } = this.coordinates(event);
    const inside=r=>col>=r.x&&col<=r.x+r.w&&row>=r.y&&row<=r.y+r.h;
    // Prefer actual displayed bounds over padding, in front-to-back order.
    // If only padded targets overlap, choose the closest visible center.
    const front=[...this.hits].reverse();
    const exact=front.find(h=>inside(h.core??h));
    if(exact)return exact.id;
    let best=null,distance=Infinity;
    for(const h of front)if(inside(h)){
      const c=h.core??h;
      const d=Math.hypot((col-c.x-c.w/2)*this.cellW,(row-c.y-c.h/2)*this.cellH);
      if(d<distance){distance=d;best=h;}
    }
    return best?.id??null;
  }
}
