import { clamp, lerp } from "./math.mjs";
import { frillRowAt, trailRuns } from "./ribbon-surface.mjs";
import { frillHalfWidth } from "./frilled-surface.mjs";
import { frillOptics, panelInkCount } from "./optics.mjs";
import { glyphSeedAt, materialGlyphAt, MATERIAL_GLYPHS, mixColor } from "./glyphs.mjs";
import { drawGlyph } from "./glyph-atlas.mjs";

const mix = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const area = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function hash(i, j, k, phase) {
  const x = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + phase * 13.1) * 43758.5453;
  return x - Math.floor(x);
}

// Expose the geometry separately for tests and depth composition.
export function frillPanels(item, start, end) {
  const panels = [];
  let a = frillRowAt(item, start);
  for (let i = start; i < end; i++) {
    const b = frillRowAt(item, i + 1);
    for (let j = 0; j < 4; j++) {
      const p = [a[j], a[j+1], b[j+1], b[j]];
      panels.push({ i, j, p, depth: p.reduce((z, v) => z + v.z, 0) / 4 });
    }
    a = b;
  }
  return panels.sort((a,b) => a.depth - b.depth || a.i - b.i || a.j - b.j);
}

// Compose frills and strands in shared depth bins using actual panel depths.
// Batch by appendage within each small bin to bound Canvas state changes.
export function surfaceRuns(jelly) {
  const bins = new Map(), size = Math.max(1.5, jelly.baseSize * 0.012);
  const add = run => {
    let list = bins.get(run.bin);
    if (!list) bins.set(run.bin, list = []);
    list.push(run);
  };
  for (const run of trailRuns(jelly, item => !item.frill)) add(run);
  const append = (parent, item, branch) => {
    if (!item.frill) return;
    const groups = new Map();
    for (const panel of frillPanels(item, 0, item.chain.count - 1)) {
      if (!Number.isFinite(panel.depth)) continue;
      const bin = Math.floor(panel.depth / size);
      let run = groups.get(bin);
      if (!run) {
        run = { parent, item, branch, start: 0, end: item.chain.count - 1, bin, panels: [] };
        groups.set(bin, run); add(run);
      }
      run.panels.push(panel);
    }
  };
  for (const item of jelly.chains) {
    append(item, item, false);
    for (const branch of item.branches ?? []) append(item, branch, true);
  }
  return [...bins.keys()].sort((a,b) => a-b).flatMap(bin => bins.get(bin));
}

export function drawFrilledSurface(frame, occlusion, jelly, item, start, end, alphaAt,
  panels = frillPanels(item, start, end)) {
  const ctx = frame.ctx, phase = item.phase ?? 0, palette = jelly.palette;
  const last = item.chain.count - 1;
  for (const {i,j,p,depth} of panels) {
    const alpha = alphaAt((i+0.5)/last);
    if (!(alpha > 0.012)) continue;
    const [a,b,c,d] = p;
    const projectedArea = (Math.abs(area(a,b,c)) + Math.abs(area(a,c,d))) * 0.5;
    const width = (Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z) + Math.hypot(c.x-d.x,c.y-d.y,c.z-d.z))*0.5;
    const height = (Math.hypot(d.x-a.x,d.y-a.y,d.z-a.z) + Math.hypot(c.x-b.x,c.y-b.y,c.z-b.z))*0.5;
    const face = clamp(projectedArea / Math.max(0.001,width*height), 0,1);
    if (projectedArea < 0.001) continue;
    const along = (i+0.5)/last, margin = j===0 || j===3;
    const optics = frillOptics(face, margin, along);
    // A thin translucent veil only where the whole panel clears the bell.
    // Preserve ASCII material and the bell's existing occlusion contour.
    const xs = p.map(v=>v.x), ys = p.map(v=>v.y);
    const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
    if (!occlusion.stroke(x0,y0,x1,y1,0)) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(0,2,4,${clamp(alpha*optics.veil,0,0.20)})`;
      ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.lineTo(c.x,c.y); ctx.lineTo(d.x,d.y); ctx.closePath(); ctx.fill();
    }
    // Stratified, seeded sampling in material coordinates. No longitudinal
    // fiber grid: spots travel with the tissue, not the animation clock.
    const n = panelInkCount(item.chain.segmentLength, frillHalfWidth(item), along, frame.cellW, frame.cellH);
    const light = clamp(optics.light + depth/Math.max(20,jelly.baseSize)*0.16,0.22,0.94);
    for(let k=0;k<n;k++) {
      const t=(k+0.15+0.7*hash(i,j,k*2,phase))/n;
      const q=0.08+0.84*hash(i,j,k*2+1,phase);
      const pos=mix(mix(a,b,q),mix(d,c,q),t);
      if(occlusion.glyph(pos.x,pos.y,frame.cellH*0.38)) continue;
      const pore=hash(i,j,k+31,phase);
      const intensity=alpha*optics.visibility*(0.32+face*0.32)*(margin?1.13:0.82)*(0.45+0.55*pore);
      ctx.fillStyle=mixColor(palette.armDark,margin?palette.armHot:palette.arm,light,intensity);
      const glyph=materialGlyphAt(clamp(0.12+0.48*pore,0,1),glyphSeedAt(i,j*17+k,phase),MATERIAL_GLYPHS.ribbon);
      drawGlyph(frame,glyph,pos.x,pos.y);
    }
    // Irregular marginal highlights, not continuous parallel edge lines.
    if(margin && hash(i,j,99,phase)>0.18) {
      const pos=mix(j===0?a:b,j===0?d:c,0.42);
      if(!occlusion.glyph(pos.x,pos.y,frame.cellH*0.38)) {
        ctx.fillStyle=mixColor(palette.arm,palette.armHot,light,alpha*optics.visibility*(0.34+0.22*(1-face)));
        drawGlyph(frame,materialGlyphAt(0.55,glyphSeedAt(i,j,phase),MATERIAL_GLYPHS.ribbon),pos.x,pos.y);
      }
    }
  }
}
