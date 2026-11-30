const bindings=[{dirs:['KeyW','KeyD','KeyS','KeyA'],fire:'Space'},{dirs:['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'],fire:'Enter'},{dirs:['KeyI','KeyL','KeyK','KeyJ'],fire:'KeyU'},{dirs:['Numpad8','Numpad6','Numpad5','Numpad4'],fire:'Numpad0'}];
export function createControls(root,active){
 const keys=new Map(),touch=new Map();let order=0;
 const reset=()=>{keys.clear();touch.clear();};
 const capture=event=>active()&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement?.tagName)&&bindings.some(b=>b.dirs.includes(event.code)||b.fire===event.code);
 window.addEventListener('keydown',event=>{if(!capture(event))return;event.preventDefault();if(!keys.has(event.code))keys.set(event.code,++order);});
 window.addEventListener('keyup',event=>{if(keys.has(event.code))event.preventDefault();keys.delete(event.code);});window.addEventListener('blur',reset);document.addEventListener('visibilitychange',reset);
 for(const button of root.querySelectorAll('[data-control]')){
  const release=e=>touch.delete(e.pointerId);button.addEventListener('pointerdown',e=>{e.preventDefault();button.setPointerCapture(e.pointerId);touch.set(e.pointerId,{action:button.dataset.control,order:++order});});for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,release);
 }
 function read(seat){const b=bindings[seat];let dir=-1,last=0,fire=keys.has(b.fire);b.dirs.forEach((key,i)=>{const n=keys.get(key)??0;if(n>last){last=n;dir=i;}});
  if(seat===0)for(const t of touch.values()){if(t.action==='fire')fire=true;else if(t.order>last){dir=Number(t.action);last=t.order;}}
  let pad;try{pad=Array.from(navigator.getGamepads?.()??[]).filter(Boolean)[seat];}catch{/* Gamepad access is optional. */}if(pad){let x=pad.axes[0]??0,y=pad.axes[1]??0;if(pad.buttons[12]?.pressed)y=-1;if(pad.buttons[13]?.pressed)y=1;if(pad.buttons[14]?.pressed)x=-1;if(pad.buttons[15]?.pressed)x=1;if(Math.max(Math.abs(x),Math.abs(y))>.35)dir=Math.abs(x)>Math.abs(y)?x>0?1:3:y>0?2:0;fire||=!!(pad.buttons[0]?.pressed||pad.buttons[7]?.pressed);}
  return {dir,fire};
 }
 return {read,reset};
}
