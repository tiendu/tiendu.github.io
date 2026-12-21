import test from "node:test";
import assert from "node:assert/strict";
import { PLANTS, DECOR } from "../species.mjs";
import { createAquarium, addPlant, addDecor } from "../model.mjs";
import { plantScenery, decorScenery, gravelScenery, sceneryColors } from "../client/scenery.mjs";
import { AsciiTank } from "../client/renderer.mjs";
import { TankMotion } from "../client/motion.mjs";

const grid = {cols:123,rows:72,sx:2.29,sy:2.57,aspect:1.65};

function checkMarks(marks) {
  assert.ok(Object.isFrozen(marks) && marks.length > 0);
  assert.equal(new Set(marks.map(m => m.x + "," + m.y)).size, marks.length);
  for (const m of marks) {
    assert.ok(Object.isFrozen(m) && Number.isInteger(m.x) && Number.isInteger(m.y));
    assert.match(m.char, /^[!-~]$/);
    assert.ok(Number.isInteger(m.code) && m.code >= 0 && m.code < 64);
  }
}

test("every plant has its own deterministic shaded shape and growth stages", () => {
  const signatures = new Set();
  for (const species of Object.keys(PLANTS)) {
    const plant = Object.freeze({species, seed:.42, growth:1, vitality:100});
    const art = plantScenery(plant, grid);
    checkMarks(art);
    const young = plantScenery({...plant, growth:.25}, grid);
    checkMarks(young);
    assert.ok(art.length > young.length, species + " has more mature foliage");
    assert.ok(art.every(m => Math.abs(m.x) < grid.cols/2 && Math.abs(m.y) < grid.rows + 8));
    assert.ok(new Set(art.map(m => m.code)).size > 2, species + " is shaded");
    assert.strictEqual(plantScenery({...plant}, {...grid}), art);
    assert.notDeepEqual(art, plantScenery({...plant,seed:.72},grid), species + " differs by seed");
    signatures.add(JSON.stringify(art));
  }
  assert.equal(signatures.size, Object.keys(PLANTS).length);
});

test("stone, cave and driftwood are distinct, with a real open cave entrance", () => {
  const art = {};
  for (const species of Object.keys(DECOR)) {
    const item = Object.freeze({species,seed:.42});
    const marks = decorScenery(item, grid);
    checkMarks(marks);
    assert.ok(marks.length > 20);
    assert.ok(new Set(marks.map(m => m.code)).size > 4);
    assert.strictEqual(decorScenery({...item}, {...grid}), marks);
    assert.notDeepEqual(decorScenery({...item,seed:.73},grid), marks);
    art[species] = marks;
  }
  assert.equal(new Set(Object.values(art).map(JSON.stringify)).size, 3);
  assert.ok(!art.cave.some(m => m.x === 0 && m.y === -1));
  assert.ok(art.cave.some(m => Math.abs(m.x) <= 2 && m.y < -8));
  assert.ok(art.cave.some(m => m.x > 7 && m.y === -1));
  assert.ok(art.cave.some(m => m.x < -7 && m.y === -1));
});

test("irregular gravel is sparse, deterministic and restricted to the floor", () => {
  const ground = x => 23 + Math.sin(x/8);
  const marks = gravelScenery(grid, 42, ground);
  checkMarks(marks);
  assert.ok(marks.every(m => m.x >= 0 && m.x < grid.cols && m.y >= Math.floor(ground(m.x/grid.sx)*grid.sy) && m.y < grid.rows));
  let area = 0;
  for (let x=0;x<grid.cols;x++) area += grid.rows-Math.floor(ground(x/grid.sx)*grid.sy);
  assert.ok(marks.length > area*.25 && marks.length < area*.95);
  assert.strictEqual(gravelScenery({...grid},42,ground),marks);
  assert.notDeepEqual(gravelScenery(grid,43,ground),marks);
});

test("scenery materials respond visually to night, aging and algae", () => {
  const day = sceneryColors("#85a85c",1,{plant:true});
  const night = sceneryColors("#85a85c",0,{plant:true});
  const wilted = sceneryColors("#85a85c",1,{plant:true,vitality:10});
  const stone = sceneryColors("#a09b8a",1);
  const algae = sceneryColors("#a09b8a",1,{algae:90});
  for(let code=0;code<64;code++) {
    for(const colors of [day,night,wilted,stone,algae]) assert.match(colors(code), /^#[\da-f]{6}$/i);
    assert.notEqual(day(code),night(code));
  }
  assert.notEqual(wilted(7),day(7));
  assert.notEqual(stone(7),algae(7));
});

function canvas(width,height) {
  return {clientWidth:width,clientHeight:height,getContext:()=>({
    setTransform(){},measureText(){return {width:7}},createLinearGradient(){return {addColorStop(){}}},fillRect(){},
    fillText(char,x,y){
      assert.match(char,/^[!-~]$/);
      assert.ok(x>=0&&x<=width&&y>=0&&y<=height);
    }
  })};
}

test("planted tanks render and retain existing biological state at mobile and desktop widths", () => {
  globalThis.window={devicePixelRatio:2};
  try {
    const now=1760000000000,state=createAquarium(now,52);
    state.plants=[];state.decor=[];
    Object.keys(PLANTS).forEach((species,i)=>addPlant(state,species,(i+.5)/10,now,1));
    Object.keys(DECOR).forEach((species,i)=>addDecor(state,species,(i+.5)/3,now));
    const snapshot=JSON.stringify(state);
    for(const [w,h] of [[304,340],[374,388],[1100,495]]){
      const r=new AsciiTank(canvas(w,h)),m=new TankMotion();
      r.resize();m.setGrid(r.cols,r.rows,r.detailCols,r.detailRows);m.sync(state);
      r.draw(state,m,null,false,now);
      assert.equal(r.hits.length,state.fish.length);
      assert.ok(r.detailCells.filter(Boolean).length>r.detailCols*3);
      assert.equal(JSON.stringify(state),snapshot);
    }
  } finally {delete globalThis.window;}
});

test("foreground foliage cannot overwrite protected fine fish glyphs", () => {
  globalThis.window={devicePixelRatio:2};
  try {
    const r=new AsciiTank(canvas(374,388));r.resize();
    r.putDetail(10,10,"@", "#ffffff",true);
    r.putDetail(11,10,"@", "#ffffff",false);
    r.respectFish=true;
    r.putDetail(10,10,"+", "#548252");
    r.putDetail(11,10,"+", "#548252");
    assert.equal(r.detailCells[10*r.detailCols+10].char,"@");
    assert.equal(r.detailCells[10*r.detailCols+11].char,"+");
    r.respectFish=false;
    const i=r.detailToCoarse[10*r.detailCols+10];
    r.put(i%r.cols,Math.floor(i/r.cols),".","#345555");
    assert.equal(r.protectedFine[10*r.detailCols+10],0);
  } finally {delete globalThis.window;}
});
