// Original sculpted ASCII creatures. Coordinates describe anatomical
// cross-sections and translucent fin membranes, NOT images or pixel sprites.
// x runs from tail to nose, y is measured in body-length units (down = +).
const fin = (anchor, points, material = "fin") => ({ anchor, points, material });
const line = (points, material = "ray") => ({ points, material });
const creature = (width, bounds, tail, eye, profile, fins = [], lines = []) =>
  ({ width, bounds, tail, eye, profile, fins, lines });
export const CREATURE_FORMS = Object.freeze({
  neon: creature(30, [-.25,.24], .30, [.86,-.035],
    [[.23,-.018,.027],[.34,-.045,.045],[.49,-.105,.098],[.66,-.133,.103],[.81,-.088,.074],[.92,-.038,.049],[.97,-.008,.017]],
    [fin([.29,0],[[.29,0],[.04,-.16],[.07,-.04],[.15,0],[.07,.04],[.04,.16]]),
      fin([.59,-.06],[[.47,-.07],[.55,-.205],[.66,-.12],[.69,-.06]]),
      fin([.53,.056],[[.37,.042],[.42,.12],[.69,.17],[.72,.05]]),
      fin([.78,.02],[[.78,.028],[.63,.075],[.70,.113]],"ray")]),
  guppy: creature(34, [-.30,.29], .37, [.87,-.043],
    [[.29,-.023,.023],[.43,-.05,.05],[.58,-.095,.105],[.73,-.115,.123],[.85,-.09,.078],[.95,-.032,.043],[.99,-.014,.016]],
    [fin([.34,0],[[.34,0],[.105,-.214],[.014,-.24],[.028,-.05],[.025,.08],[.01,.24],[.12,.202]],"tail"),
      fin([.59,-.058],[[.40,-.03],[.47,-.18],[.62,-.21],[.68,-.075]]),
      fin([.63,.065],[[.51,.053],[.52,.16],[.70,.12],[.74,.071]]),
      fin([.78,.018],[[.78,.018],[.65,.067],[.72,.108]],"ray")]),
  betta: creature(41, [-.37,.41], .40, [.87,-.065],
    [[.33,-.043,.048],[.46,-.089,.077],[.63,-.145,.128],[.79,-.133,.122],[.89,-.099,.075],[.97,-.04,.04],[.995,-.018,.007]],
    [fin([.38,0],[[.39,.025],[.30,-.16],[.21,-.26],[.08,-.315],[.018,-.285],[.035,-.09],[.015,.08],[.035,.275],[.10,.315],[.22,.260],[.30,.16]],"tail"),
      fin([.64,-.10],[[.36,-.034],[.33,-.18],[.43,-.28],[.58,-.26],[.73,-.113]]),
      fin([.67,.07],[[.37,.018],[.31,.16],[.36,.31],[.48,.35],[.57,.30],[.67,.25],[.82,.105]],"tail"),
      fin([.80,.018],[[.80,.018],[.64,.095],[.71,.14]],"ray")],
    [line([[.79,.072],[.71,.204],[.70,.323]],"accent"),line([[.84,.065],[.82,.18],[.80,.26]],"accent")]),
  angelfish: creature(36, [-.58,.65], .30, [.86,-.045],
    [[.27,-.038,.035],[.40,-.093,.089],[.51,-.20,.195],[.65,-.282,.255],[.78,-.221,.193],[.87,-.12,.102],[.96,-.055,.054],[.99,-.006,.021]],
    [fin([.34,0],[[.34,0],[.08,-.145],[.045,-.16],[.11,-.026],[.11,.027],[.045,.16],[.08,.145]]),
      fin([.63,-.17],[[.40,-.06],[.41,-.23],[.50,-.39],[.635,-.555],[.75,-.25],[.78,-.13]],"fin"),
      fin([.60,.14],[[.38,.07],[.42,.242],[.57,.503],[.63,.438],[.77,.193]],"fin"),
      fin([.80,.008],[[.80,.01],[.58,.089],[.69,.18]],"ray")],
    [line([[.78,.115],[.72,.32],[.67,.615]],"accent"),line([[.83,.10],[.8,.33],[.78,.52]],"accent")]),
  cory: creature(36, [-.31,.26], .26, [.84,-.02],
    [[.23,-.034,.03],[.36,-.087,.061],[.52,-.16,.126],[.66,-.177,.154],[.79,-.12,.14],[.88,-.065,.114],[.96,.016,.08],[.99,.04,.06]],
    [fin([.27,0],[[.27,0],[.03,-.16],[.10,-.023],[.10,.023],[.03,.15]]),
      fin([.55,-.10],[[.43,-.065],[.53,-.29],[.65,-.10]]),
      fin([.70,.042],[[.70,.042],[.51,.196],[.66,.177],[.74,.10]],"ray")],
    [line([[.94,.055],[1.03,.13],[1.06,.197]],"accent"),line([[.95,.08],[1.01,.21]],"accent")]),
  shrimp: creature(33, [-.34,.32], .12, [.79,-.085],
    [[.11,.05,.12],[.22,-.014,.117],[.36,-.085,.106],[.52,-.152,.076],[.67,-.168,.052],[.79,-.11,.020],[.87,-.073,-.026]],
    [fin([.18,.069],[[.18,.065],[.015,.0],[.035,.078],[.007,.15],[.18,.123]],"tail")],
    [line([[.77,-.081],[.86,-.22],[1.06,-.30]],"ray"),line([[.78,-.076],[.88,-.13],[1.10,-.152]],"ray"),
      line([[.73,.015],[.77,.19],[.87,.25]],"ray"),line([[.63,.03],[.65,.207],[.74,.258]],"ray"),
      line([[.53,.05],[.50,.205],[.57,.258]],"ray"),line([[.39,.07],[.36,.21],[.41,.26]],"ray")]),
  snail: creature(30, [-.37,.16], 0, [.87,-.045], [],
    [],[line([[.87,-.038],[.88,-.172],[.93,-.22]],"ray"),line([[.91,-.044],[1.01,-.135]],"ray")]),
  kuhli: creature(43, [-.25,.25], .34, [.91,-.019],
    [[.025,-.014,.014],[.15,-.051,.048],[.31,-.076,.073],[.53,-.083,.080],[.74,-.089,.076],[.89,-.072,.063],[.97,-.032,.03],[1.0,-.01,.012]],
    [fin([.17,0],[[.19,0],[.035,-.064],[.015,.053],[.08,.08]],"fin"),
      fin([.76,.024],[[.76,.018],[.62,.12],[.76,.083]],"ray")],
    [line([[.97,.009],[1.05,.058]],"ray")]),
  oto: creature(33, [-.23,.23], .27, [.88,-.025],
    [[.24,-.027,.027],[.39,-.05,.047],[.54,-.105,.081],[.67,-.132,.103],[.83,-.093,.094],[.95,-.032,.063],[.99,.003,.043]],
    [fin([.29,0],[[.29,0],[.025,-.14],[.105,-.01],[.10,.02],[.025,.14]]),
      fin([.56,-.082],[[.42,-.044],[.52,-.215],[.64,-.095]]),
      fin([.78,.04],[[.78,.045],[.59,.16],[.75,.113]],"ray")]),
  endler: creature(31, [-.24,.25], .34, [.86,-.025],
    [[.29,-.021,.021],[.45,-.047,.043],[.58,-.077,.063],[.73,-.083,.081],[.87,-.069,.069],[.98,-.012,.015]],
    [fin([.33,0],[[.33,0],[.075,-.13],[.035,-.016],[.11,.012],[.035,.14],[.10,.137]],"tail"),
      fin([.58,-.056],[[.41,-.035],[.53,-.15],[.65,-.074]]),
      fin([.74,.021],[[.74,.027],[.61,.097],[.71,.097]],"ray")]),
  gourami: creature(37, [-.30,.47], .28, [.86,-.06],
    [[.25,-.032,.045],[.38,-.084,.105],[.52,-.156,.171],[.68,-.186,.196],[.80,-.143,.133],[.92,-.065,.051],[.98,-.026,.014]],
    [fin([.30,0],[[.30,0],[.03,-.158],[.045,.15],[.13,.13]]),
      fin([.60,-.13],[[.30,-.04],[.36,-.18],[.57,-.27],[.71,-.24],[.79,-.14]]),
      fin([.61,.13],[[.29,.025],[.34,.19],[.49,.29],[.65,.255],[.79,.13]]),
      fin([.79,.03],[[.79,.018],[.60,.103],[.72,.14]],"ray")],
    [line([[.78,.098],[.73,.25],[.71,.445]],"accent"),line([[.83,.075],[.82,.25],[.79,.35]],"accent")]),
  amano: creature(37, [-.33,.32], .12, [.80,-.058],
    [[.10,.034,.107],[.24,-.035,.116],[.42,-.093,.10],[.61,-.128,.06],[.74,-.124,.04],[.84,-.080,.018],[.89,-.05,-.016]],
    [fin([.17,.065],[[.17,.065],[.01,-.02],[.045,.06],[.01,.15],[.15,.12]],"tail")],
    [line([[.80,-.063],[.91,-.23],[1.11,-.3]],"ray"),line([[.81,-.05],[.94,-.16],[1.12,-.12]],"ray"),
      line([[.77,.018],[.82,.18],[.9,.23]],"ray"),line([[.66,.038],[.70,.19],[.76,.26]],"ray"),
      line([[.55,.06],[.56,.212],[.63,.25]],"ray"),line([[.40,.09],[.40,.21],[.46,.26]],"ray")]),
  chili: creature(29, [-.22,.22], .28, [.86,-.024],
    [[.23,-.02,.02],[.37,-.042,.042],[.57,-.095,.09],[.73,-.103,.098],[.88,-.065,.061],[.98,-.012,.014]],
    [fin([.29,0],[[.29,0],[.03,-.13],[.115,0],[.03,.13]]),
      fin([.62,-.062],[[.49,-.053],[.58,-.17],[.68,-.07]]),
      fin([.72,.044],[[.47,.042],[.55,.14],[.73,.06]])]),
  hillstream: creature(40, [-.26,.30], .26, [.87,-.036],
    [[.24,-.025,.03],[.39,-.04,.05],[.55,-.077,.096],[.71,-.115,.138],[.86,-.125,.134],[.96,-.066,.094],[.99,-.024,.047]],
    [fin([.27,0],[[.27,0],[.035,-.15],[.12,0],[.035,.15]]),
      fin([.72,.026],[[.93,.06],[.91,.17],[.77,.245],[.55,.25],[.39,.16],[.52,.085]],"fin"),
      fin([.75,-.04],[[.94,-.045],[.88,-.172],[.72,-.24],[.51,-.19],[.40,-.075]],"fin")]),
  crayfish: creature(41, [-.34,.34], .14, [.65,-.07],
    [[.13,.025,.104],[.27,-.038,.095],[.40,-.09,.09],[.53,-.13,.085],[.64,-.11,.067],[.72,-.055,.018]],
    [fin([.17,.04],[[.18,.02],[.026,-.085],[.005,.06],[.045,.16],[.175,.10]],"tail"),
      fin([.65,-.045],[[.6,-.08],[.74,-.144],[.81,-.25],[.92,-.30],[1.035,-.246],[.96,-.218],[.89,-.22],[.94,-.145],[.83,-.145],[.76,-.09]],"accent"),
      fin([.65,.05],[[.62,.02],[.75,.106],[.80,.215],[.92,.29],[1.035,.20],[.94,.182],[.88,.21],[.94,.11],[.84,.09],[.75,.04]],"accent")],
    [line([[.68,-.045],[.88,-.095],[1.12,-.04]],"ray"),
      line([[.68,-.06],[.9,-.19],[1.12,-.16]],"ray"),
      line([[.60,.062],[.57,.21],[.72,.29]],"ray"),
      line([[.50,.069],[.45,.21],[.54,.29]],"ray"),
      line([[.39,.073],[.34,.21],[.42,.27]],"ray")]),
  ramshorn: creature(31, [-.55,.17], 0, [.88,-.038], [],
    [],[line([[.87,-.038],[.89,-.18],[.98,-.245]],"ray"),line([[.92,-.04],[1.03,-.16]],"ray")]),
  clam: creature(26, [-.37,.19], 0, null, []),
});

const SAT = v => Math.min(1, Math.max(0, v));
const lerp = (a,b,t) => a + (b-a)*t;
const grain = (x,y) => {
  const h = Math.imul(x + 137, 374761393) ^ Math.imul(y + 53, 668265263);
  return ((h ^ h >>> 13) >>> 0) % 1024 / 1023;
};

// Density and color carry independent depth signals. No Unicode blocks,
// emoji, images, or pixel rectangles: every visible sample is printable ASCII.
const DENSITY = ".,:;-+=*#%@";
const MATERIALS = Object.freeze(["body","back","belly","fin","tail","accent","stripe","shadow","ray","shell","eye","mouth"]);
export const VOLUME_MATERIALS = MATERIALS;
const LEVELS = 9;
export const VOLUME_LEVELS = LEVELS;
const code = (material, light) => MATERIALS.indexOf(material) * LEVELS + Math.round(SAT(light)*(LEVELS-1));
const sample = (material, light, glyph = null) => ({ material, light: SAT(light), glyph });

function interpolateProfile(profile, x) {
  if (!profile.length || x < profile[0][0] || x > profile.at(-1)[0]) return null;
  for (let i = 1; i < profile.length; i++) {
    if (x > profile[i][0]) continue;
    const a = profile[i-1], b = profile[i], t = (x-a[0])/(b[0]-a[0]);
    return [lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
  }
  return null;
}
function insidePolygon(x,y,points) {
  let hit = false;
  for (let i = 0, j = points.length-1; i < points.length; j=i++) {
    const [ax,ay]=points[i], [bx,by]=points[j];
    if ((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) hit=!hit;
  }
  return hit;
}
function distanceToSegment(x,y,a,b) {
  const dx=b[0]-a[0], dy=b[1]-a[1], t=SAT(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy || 1));
  return Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t);
}

function bodyMaterial(species,x,p,genes,noise) {
  let material = p < -.73 ? "back" : p > .63 ? "belly" : "body";
  // Species markings live on the anatomical surface, so they follow a turn.
  if (species==="neon") {
    if (p>-.42 && p<.05 && x<.90) material="stripe";
    else if (p>.05 && x<.67) material="accent";
    else if (p<-.4) material="back";
  } else if (species==="chili") {
    if (Math.abs(p+.03)<.32&&x<.84) material="shadow";
    else if(p<.53&&p>-.74) material="accent";
  } else if (species==="hillstream") {
    if(noise>.61||((x+p*.035)*14)%1<.19)material="shadow";
    else if(noise<.18)material="accent";
  } else if (species==="crayfish") {
    if(x<.51&&((x+p*.018)*15)%1<.23)material="shadow";
    else if(p>.30)material="accent";
  } else if (species==="angelfish") {
    const band = ((x+p*.026)*12.7)%1;
    if (band<.21 && x<.93) material="shadow";
    else if (p>0.05) material="belly";
  } else if (species==="kuhli") {
    material=((x+.014*p)*13)%1<.47?"shadow":"accent";
  } else if (species==="oto" && p>-.3 && p<.32) material="shadow";
  else if (species==="gourami" && ((x+p*.045)*16)%1<.29) material="stripe";
  else if (species==="endler") {
    if ((x>.49&&x<.64&&p<.37)||(x>.78&&p>.1&&p<.63)) material="accent";
    if (x>.63&&x<.72&&Math.abs(p)<.48) material="shadow";
    else if (p<-.19) material="stripe";
  } else if (species==="cory" && (noise>.69 || (p>.03&&p<.27&&x<.7))) material="shadow";
  else if ((species==="shrimp"||species==="amano") && x<.72) {
    if ((x*10.5+p*.13)%1<.17) material="shadow";
    else if (species==="amano"&&noise>.76&&Math.abs(p)<.55) material="shadow";
    else if (p>.15) material="belly";
  }
  if (material==="body" && genes.pattern===1 && ((x+.025*p)*11)%1<.23) material="accent";
  else if (material==="body" && genes.pattern===2 && noise>.78) material="shadow";
  return material;
}

function bodyAt(species, form, x, y, genes, noise) {
  const bounds=interpolateProfile(form.profile,x);
  if (!bounds || y<bounds[0] || y>bounds[1]) return null;
  const p=(y-(bounds[0]+bounds[1])/2)/Math.max(.008,(bounds[1]-bounds[0])/2);
  const z=Math.sqrt(Math.max(0,1-p*p));
  // Approximate an elliptical cross-section normal: broad lit shoulder,
  // dark underside, a narrow specular glint, and shadow around the gill.
  const highlight=.22*Math.exp(-Math.pow((p+.36)*4.6,2))*Math.exp(-Math.pow((x-.58)*3.2,2));
  let light=.14+.65*z-.30*p+highlight+(noise-.5)*.06;
  // Curved gill line and shaded belly clarify the body contour.
  const gill=.76+.025*Math.cos(p*2.9);
  if (Math.abs(x-gill)<.018&&p>-.65&&p<.72) light-=.22;
  const mat=bodyMaterial(species,x,p,genes,noise);
  if(mat==="shadow") light*=.76;
  if(mat==="stripe") light=Math.min(1,light+.16);
  return sample(mat,light);
}

function shellAt(species,x,y,pose) {
  if (species==="snail"||species==="ramshorn") {
    // Foot/head are a low curved surface beneath a raised, coiled shell.
    const flat=species==="ramshorn";
    const dx=(x-.40)/(flat?.37:.36),dy=(y+(flat?.205:.075))/(flat?.335:.269), r=Math.hypot(dx,dy);
    if(r<=1){
      const z=Math.sqrt(1-r*r), theta=Math.atan2(dy,dx), spiral=(r*(flat?2.9:2.3)+theta/(2*Math.PI)+3)%1;
      const mat=spiral<.20&&r>.12?"shadow":"shell";
      return sample(mat,.26+.60*z-.26*dy+(spiral<.10?.11:0));
    }
    const foot=(x-.55)**2/.46**2+(y-.08)**2/.084**2;
    const head=(x-.86)**2/.14**2+(y+.004)**2/.082**2;
    if(foot<1||head<1) return sample("body",.55+.34*Math.sqrt(1-Math.min(foot,head)));
  } else {
    const open=pose<0?.89:1,dx=(x-.50)/.47,dy=(y+.025)/(.29*open),r=Math.hypot(dx,dy);
    if(r<=1 && y<.11*open){
      const z=Math.sqrt(1-r*r), radii=Math.atan2(dx,Math.max(.025,-dy+.60));
      const rib=(Math.abs(radii)*9)%1;
      return sample(rib<.16?"shadow":"shell",.24+.58*z-.25*dy+(rib>.5?.09:0));
    }
    if(Math.abs(y-.115*open)<.032&&x>.12&&x<.88) return sample("belly",.54,"-");
  }
  return null;
}

function finAt(species,form,x,y,noise,genes) {
  for(const f of form.fins){
    if(!insidePolygon(x,y,f.points)) continue;
    const dx=x-f.anchor[0],dy=y-f.anchor[1],angle=Math.atan2(dy,dx);
    const rays=(Math.sin(angle*27+Math.hypot(dx,dy)*9)+1)/2;
    const dist=Math.hypot(dx,dy);
    const light=.15+.38*rays+.17*(1-SAT(dist*2.4))-.10*Math.max(0,y)+.06*noise;
    let mat=f.material;
    if(species==="angelfish" && x>.35 && f.material==="fin" && ((x+y*.035)*12.7)%1<.18) mat="shadow";
    if(f.material==="tail"&&((genes.pattern===2&&noise>.66)|| (genes.pattern===1&&rays>.74))) mat="accent";
    const rayGlyph=rays>.93&&dist>.08
      ? Math.abs(dy)<Math.abs(dx)*.22?"-":Math.abs(dx)<Math.abs(dy)*.18?"|":dx*dy>0?"\\":"/"
      : null;
    return sample(mat,light+(rays>.88?.12:0),rayGlyph);
  }
  return null;
}

function rayAt(form,x,y,step,pose) {
  for(const ray of form.lines) for(let i=1;i<ray.points.length;i++){
    let a=ray.points[i-1],b=ray.points[i];
    // Faint whiskers and legs flex without deforming the main body.
    if(ray.material==="ray"&&pose!==0&&i>1) b=[b[0],b[1]+pose*.025];
    if(distanceToSegment(x,y,a,b)<step*.26){
      const dx=b[0]-a[0],dy=b[1]-a[1],glyph=Math.abs(dy)<Math.abs(dx)*.3?"-":Math.abs(dx)<Math.abs(dy)*.22?"|":dx*dy<0?"/":"\\";
      return sample(ray.material,.65,glyph);
    }
  }
  return null;
}

function trimVolume(grid, codes) {
  let top=0,bottom=grid.length-1,left=grid[0].length,right=-1;
  while(top<bottom&&!grid[top].some(c=>c!==" "))top++;
  while(bottom>top&&!grid[bottom].some(c=>c!==" "))bottom--;
  for(let y=top;y<=bottom;y++)for(let x=0;x<grid[y].length;x++)if(grid[y][x]!==" "){left=Math.min(left,x);right=Math.max(right,x);}
  if(right<left)return {lines:["o"],width:1,height:1,materials:[[code("eye",1)]]};
  const lines=[],materials=[];
  for(let y=top;y<=bottom;y++){lines.push(grid[y].slice(left,right+1).join(""));materials.push(codes[y].slice(left,right+1));}
  return {lines,width:right-left+1,height:bottom-top+1,materials};
}

// Sampling is performed only once per cached stage/genes/pose combination.
// Sub-cell sampling explicitly handles the small variable-coverage silhouette.
export function sculptFish(species, stage, genes, pose, turning, fry, scale=1, finPose=0) {
  if (fry) return {lines:[" .:o="],width:5,height:1,materials:[[0,code("body",.55),code("body",.72),code("eye",1),code("body",.51)]]};
  const form=CREATURE_FORMS[species], size=[.56,.79,1][stage]*[.90,1,1.10][genes.size];
  const baseW=form.width*size*scale;
  const turnAmount=turning===true||turning===2?1:turning===1?.48:0;
  const stretch=[.82,.92,1][stage]*(1+(genes.fins-1)*.17)*(1-.28*turnAmount);
  const foreshorten=form.tail>0?1-.19*turnAmount:1;
  const tail=form.tail;
  const extent=species==="shrimp"||species==="amano"||species==="crayfish"?1.13:species==="cory"||species==="kuhli"?1.075:species==="snail"||species==="ramshorn"?1.05:1.0;
  const toX=x=>x<tail?x*stretch:tail*stretch+x-tail;
  const fromX=x=>x<tail*stretch?x/stretch:tail+x-tail*stretch;
  const width=Math.max(9,Math.ceil(toX(extent)*baseW*foreshorten));
  const dy=1/(baseW*.59), minY=form.bounds[0]-.035, maxY=form.bounds[1]+.035;
  const height=Math.max(3,Math.ceil((maxY-minY)/dy));
  const grid=Array.from({length:height},()=>Array(width).fill(" "));
  const codes=Array.from({length:height},()=>Array(width).fill(0));
  const warpedY=(x,y)=>{
    if(species==="kuhli") return y-.049*Math.sin(x*8+pose*.8)*Math.sin(Math.PI*SAT(x));
    const flex=tail>0?Math.max(0,1-x/tail):0;
    return (y-pose*.057*flex*flex-(.045*turnAmount*Math.sin(Math.PI*SAT(x))))/(1+(genes.fins-1)*.12*flex);
  };
  const at=(sx,sy,noise)=>{
    const x=fromX(sx/(baseW*foreshorten)),y=warpedY(x,minY+sy*dy);
    const b=species==="snail"||species==="ramshorn"||species==="clam"?shellAt(species,x,y,pose):bodyAt(species,form,x,y,genes,noise);
    // Fins breathe independently of the tail. Only the membrane/rays warp,
    // leaving the body, eye and signature pattern anatomically stable.
    const finY=y-finPose*.041*Math.sin(x*8+1.3)*Math.min(1,Math.abs(y)*5);
    return b||finAt(species,form,x,finY,noise,genes)||rayAt(form,x,finY,dy,pose);
  };
  for(let row=0;row<height;row++)for(let col=0;col<width;col++){
    const noise=grain(col,row);
    const mid=at(col+.5,row+.5,noise);
    // Supersample the edges so thin fins/antennae taper rather than jump.
    const neighbors=[at(col+.22,row+.25,noise),at(col+.78,row+.25,noise),at(col+.22,row+.75,noise),at(col+.78,row+.75,noise)].filter(Boolean);
    if(!mid&&!neighbors.length)continue;
    let current=mid||neighbors[0];
    const coverage=(neighbors.length+(mid?1:0))/5;
    // At wide camera distances a neon's two bands may occupy less than
    // one glyph each. Preserve their colors from the supersampled surface
    // instead of letting the center sample erase the red flank.
    if(species==="neon"&&baseW<18){
      const accent=neighbors.find(n=>n.material==="accent");
      const stripe=neighbors.find(n=>n.material==="stripe");
      const y=minY+(row+.5)*dy, x=fromX((col+.5)/(baseW*foreshorten));
      if(accent&&x<.68&&y>.025)current=accent;
      else if(stripe&&y<=.025&&["body","back","belly","stripe"].includes(current.material))current=stripe;
    }
    const light=current.light;
    const membrane=current.material==="fin"||current.material==="tail";
    const density=SAT(((membrane?.19:.30)+(membrane?.57:.66)*light)*Math.pow(coverage,.74)+(noise-.5)*.055);
    const char=current.glyph&&coverage>=.4?current.glyph:DENSITY[Math.max(0,Math.min(DENSITY.length-1,Math.round(density*(DENSITY.length-1))))];
    grid[row][col]=char;
    codes[row][col]=code(current.material, light*(.57+.43*coverage));
  }
  if(form.eye){
    const ex=Math.min(width-1,Math.max(0,Math.floor(toX(form.eye[0])*baseW*foreshorten)));
    // Invert the kuhli centerline for the eye so it follows swimming motion.
    const ey=Math.min(height-1,Math.max(0,Math.floor((form.eye[1]-minY+(species==="kuhli"?.049*Math.sin(form.eye[0]*8+pose*.8)*Math.sin(Math.PI*form.eye[0]):0))/dy)));
    grid[ey][ex]="o";codes[ey][ex]=code("eye",1);
    if(baseW>=20 && species!=="snail" && species!=="ramshorn" && species!=="crayfish" && species!=="shrimp" && species!=="amano"){
      const mouthX=Math.min(width-1,Math.floor(toX(.985)*baseW*foreshorten));
      const mouthY=Math.min(height-1,Math.max(0,Math.floor((.012-minY)/dy)));
      if(grid[mouthY][mouthX]!==" "&&(mouthX!==ex||mouthY!==ey)){
        grid[mouthY][mouthX]="-"; codes[mouthY][mouthX]=code("mouth",.85);
      }
    }
  }
  return trimVolume(grid,codes);
}
