import { clamp, lerp, smoothstep } from "./math.mjs";
import { frillPointAt } from "./ribbon-surface.mjs";
import { glyphSeedAt, materialGlyphAt, MATERIAL_GLYPHS, mixColor } from "./glyphs.mjs";
import { drawGlyph } from "./glyph-atlas.mjs";

const mix = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const area = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function hash(i, j, k, phase) {
  const x = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + phase * 13.1) * 43758.5453;
  return x - Math.floor(x);
}

// Expose the geometry separately for tests. Sort within a centerline depth
// run, including the two sides of each folded cross-section.
export function frillPanels(item, start, end) {
  const last = item.chain.count - 1, panels = [];
  let a = Array.from({ length: 5 }, (_, j) => frillPointAt(item, start / last, j / 4));
  for (let i = start; i < end; i++) {
    const b = Array.from({ length: 5 }, (_, j) => frillPointAt(item, (i + 1) / last, j / 4));
    for (let j = 0; j < 4; j++) {
      const p = [a[j], a[j+1], b[j+1], b[j]];
      panels.push({ i, j, p, depth: p.reduce((z, v) => z + v.z, 0) / 4 });
    }
    a = b;
  }
  return panels.sort((a,b) => a.depth - b.depth || a.i - b.i || a.j - b.j);
}

export function drawFrilledSurface(frame, occlusion, jelly, item, start, end, alphaAt) {
  const ctx = frame.ctx, phase = item.phase ?? 0, palette = jelly.palette;
  const last = item.chain.count - 1;
  for (const {i,j,p,depth} of frillPanels(item, start, end)) {
    const alpha = alphaAt((i+0.5)/last);
    if (!(alpha > 0.012)) continue;
    const [a,b,c,d] = p;
    const signed = area(a,b,c) + area(a,c,d);
    const projectedArea = (Math.abs(area(a,b,c)) + Math.abs(area(a,c,d))) * 0.5;
    const width = (Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z) + Math.hypot(c.x-d.x,c.y-d.y,c.z-d.z))*0.5;
    const height = (Math.hypot(d.x-a.x,d.y-a.y,d.z-a.z) + Math.hypot(c.x-b.x,c.y-b.y,c.z-b.z))*0.5;
    const face = clamp(projectedArea / Math.max(0.001,width*height), 0,1);
    if (projectedArea < 0.08) continue;
    // A thin translucent veil only where the whole panel clears the bell.
    // Preserve ASCII material and the bell's existing occlusion contour.
    const xs = p.map(v=>v.x), ys = p.map(v=>v.y);
    const x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys);
    if (!occlusion.stroke(x0,y0,x1,y1,0)) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = `rgba(0,2,4,${clamp(alpha*face*0.38,0,0.25)})`;
      ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.lineTo(c.x,c.y); ctx.lineTo(d.x,d.y); ctx.closePath(); ctx.fill();
    }
    // Stratified, seeded sampling in material coordinates. No longitudinal
    // fiber grid: spots travel with the tissue, not the animation clock.
    const n = Math.min(10, Math.max(1, Math.ceil(projectedArea / (frame.cellW*frame.cellH*0.37))));
    const margin = j===0 || j===3;
    const light = clamp(0.43 + face*0.33 + (signed>0?0.13:0) + depth/Math.max(20,jelly.baseSize)*0.20,0.22,0.94);
    for(let k=0;k<n;k++) {
      const t=(k+0.15+0.7*hash(i,j,k*2,phase))/n;
      const q=0.08+0.84*hash(i,j,k*2+1,phase);
      const pos=mix(mix(a,b,q),mix(d,c,q),t);
      if(occlusion.glyph(pos.x,pos.y,frame.cellH*0.38)) continue;
      const pore=hash(i,j,k+31,phase);
      const intensity=alpha*(0.48+face*0.33)*(margin?1.08:0.84)*(0.48+0.52*pore);
      ctx.fillStyle=mixColor(palette.armDark,margin?palette.armHot:palette.arm,light,intensity);
      const glyph=materialGlyphAt(clamp(0.20+0.50*pore+face*0.16,0,1),glyphSeedAt(i,j*17+k,phase),MATERIAL_GLYPHS.ribbon);
      drawGlyph(frame,glyph,pos.x,pos.y);
    }
    // Irregular marginal highlights, not continuous parallel edge lines.
    if(margin && hash(i,j,99,phase)>0.18) {
      const pos=mix(j===0?a:b,j===0?d:c,0.42);
      if(!occlusion.glyph(pos.x,pos.y,frame.cellH*0.38)) {
        ctx.fillStyle=mixColor(palette.arm,palette.armHot,light,alpha*(0.40+0.28*face)*smoothstep(face+0.25));
        drawGlyph(frame,materialGlyphAt(0.55,glyphSeedAt(i,j,phase),MATERIAL_GLYPHS.ribbon),pos.x,pos.y);
      }
    }
  }
}
