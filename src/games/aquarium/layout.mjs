// Stable aquascape personality. It depends only on the creation timestamp,
// not the changing RNG seed; old saves retain every existing anchor.
const layoutHash = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
export function aquascapeLayout(state) {
  const n = Math.floor(state.createdAt / 1000), type = Math.floor(layoutHash(n % 9973) * 5);
  const flip = layoutHash(n % 8719 + 1) < .5;
  const profiles = [
    {name:"Island", peaks:[.48], width:.24},
    {name:"Valley", peaks:[.12,.88], width:.19},
    {name:"Forest", peaks:[.18,.78], width:.23},
    {name:"Driftwood", peaks:[.25], width:.29},
    {name:"Rock garden", peaks:[.24,.73], width:.15},
  ];
  const p = profiles[type];
  return { ...p, peaks:p.peaks.map(x=>flip?1-x:x), flip };
}

export function layoutWeight(layout,x,kind="plant") {
  const mound = Math.max(...layout.peaks.map(p=>Math.exp(-.5*((x-p)/layout.width)**2)));
  return .10+.90*mound*(kind==="surface"?.7:1);
}

// A stable, seed-based depth per plant/decor. Surface plants are never
// foreground curtains; hardscape sits behind middle swimmers.
export function sceneryDepth(item, surface=false, decor=false) {
  return surface ? .43 : decor ? .40 + item.seed*.16 : item.seed < .35 ? .18 : item.seed < .78 ? .46 : .76;
}
