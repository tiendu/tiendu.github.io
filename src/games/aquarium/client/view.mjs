// Camera preferences are presentation-only; never part of a tank save.
export const VIEW_MODES = Object.freeze(["normal", "wide", "close"]);
export const VIEW_KEY = "aquarium-view";
export function normalizeView(mode) { return VIEW_MODES.includes(mode) ? mode : "normal"; }
export function nextView(mode) { return VIEW_MODES[(VIEW_MODES.indexOf(normalizeView(mode))+1)%VIEW_MODES.length]; }
export function viewScaleFor(width, mode = "normal") {
  const w = Number.isFinite(width) ? Math.max(0,width) : 374;
  // Continuous responsive baseline: narrow phones see a larger tank,
  // while desktop preserves enough glyphs to see the sculpted anatomy.
  const points = [[0,.70],[320,.72],[400,.80],[768,.90],[1000,1]];
  let scale=1;
  for(let i=1;i<points.length;i++)if(w<=points[i][0]){
    const [a,x]=points[i-1],[b,y]=points[i];
    scale=x+(y-x)*(w-a)/(b-a);break;
  }
  const factor={normal:1,wide:.82,close:1.26}[normalizeView(mode)];
  return Math.round(scale*factor*100)/100;
}
export function readView(storage) {
  try { return normalizeView(storage?.getItem(VIEW_KEY)); } catch { return "normal"; }
}
export function writeView(storage,mode) {
  try { storage?.setItem(VIEW_KEY,normalizeView(mode)); } catch { /* optional */ }
}
