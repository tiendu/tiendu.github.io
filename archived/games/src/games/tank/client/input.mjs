const directions = [
  ['KeyW', 'ArrowUp'], ['KeyD', 'ArrowRight'],
  ['KeyS', 'ArrowDown'], ['KeyA', 'ArrowLeft'],
];
const moveKeys = directions.flat();
const neutral = () => ({ dir: -1, fire: false });

// Analog gamepad stick only. Touch uses the floating digital pad below.
export function joystickDirection(rect, x, y, previous = -1) {
  if (!rect.width || !rect.height) return -1;
  const dx = (x - rect.left) / rect.width * 2 - 1;
  const dy = (y - rect.top) / rect.height * 2 - 1;
  if (Math.hypot(dx, dy) < .15) return -1;
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const horizontal = dx > 0 ? 1 : 3, vertical = dy > 0 ? 2 : 0;
  if (Math.abs(ax - ay) < Math.hypot(dx, dy) * .12 && (previous === horizontal || previous === vertical)) return previous;
  return ax > ay ? horizontal : vertical;
}

// CSS pixels, independent of screen size and device pixel ratio. The floating
// origin follows long drags, so the thumb can reverse without returning to its
// initial touchdown. Only cardinal commands leave this input layer.
export const FLOAT_TRAVEL = 28;
export function floatingPad(origin, x, y) {
  const dx = x - origin.x, dy = y - origin.y, distance = Math.hypot(dx, dy);
  const previous = origin.dir;
  const dead = previous < 0 ? 8 : 5;
  if (distance < dead) return { ...origin, dir: -1 };
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const horizontal = dx > 0 ? 1 : 3, vertical = dy > 0 ? 2 : 0;
  const dir = Math.abs(ax - ay) < distance * .18 && (previous === horizontal || previous === vertical)
    ? previous : ax > ay ? horizontal : vertical;
  if (distance <= FLOAT_TRAVEL) return { ...origin, dir };
  const scale = FLOAT_TRAVEL / distance;
  return { x: x - dx * scale, y: y - dy * scale, dir };
}

// Refresh held commands before the server TTL, but prioritize changes.
// The 35ms floor keeps routine input traffic below the 40 messages/s limit.
export function shouldSendInput(input,previous,age){
  return age>=65 || (age>=35 && (!previous || input.dir!==previous.dir || input.fire!==previous.fire));
}

// Suppress browser editing/zoom gestures on the live game surface only.
// iOS may still handle system-level three-finger gestures outside the DOM.
export function installGestureGuard(root) {
  const active = () => root.hasAttribute('data-playing') && !root.hasAttribute('data-menu-open');
  const guard = event => {
    if (active() && event.cancelable) event.preventDefault();
  };
  const options = { capture: true, passive: false };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'selectstart', 'contextmenu', 'dragstart', 'copy', 'cut', 'paste']) {
    root.addEventListener(type, guard, options);
  }
  // Never cancel normal two-thumb movement + FIRE. Only intercept additional
  // contacts delivered to the game by the browser; pointer handlers stay intact.
  for (const type of ['touchstart', 'touchmove']) {
    root.addEventListener(type, event => {
      if (event.touches?.length >= 3) guard(event);
    }, options);
  }
}

// Capture short keyboard/touch transitions even between animation frames.
// A bounded FIFO avoids replaying a long stale sequence after a stalled frame.
export class InputBuffer {
  constructor(){this.reset();}
  reset(){this.queue=[];this.latest=neutral();}
  sample(input,now){if(input.dir===this.latest.dir&&input.fire===this.latest.fire)return;
    this.latest={...input};this.queue.push({input:this.latest,at:now});if(this.queue.length>4)this.queue.shift();}
  peek(now){while(this.queue.length&&now-this.queue[0].at>200)this.queue.shift();return this.queue[0]?.input??this.latest;}
  take(now){const input=this.peek(now);if(this.queue.length)this.queue.shift();return input;}
}
export function createControls(root, active, { haptics = () => false, onReset = () => {}, onChange = () => {} } = {}) {
  const keys = new Map(), presses = new Map();
  const pad = root.querySelector('[data-move-pad]');
  const fireButton = root.querySelector('[data-control="fire"]');
  const buttons = [...root.querySelectorAll('[data-control]')];
  let origin = null;
  let order = 0, padPointer = null, firePointer = null, gamepadNeedsNeutral = false, gamepadDir = -1;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function feedback() {
    const held = new Set([...presses.values()].map(p => p.action));
    for (const b of buttons) b.toggleAttribute('data-pressed', held.has(b.dataset.control));
  }
  function pulse(event) {
    if (event.pointerType !== 'touch' || motion.matches || !haptics()) return;
    try { navigator.vibrate?.(8); } catch { /* Optional hardware feedback. */ }
  }
  function setPress(id, action, event) {
    const old = presses.get(id);
    if ((old?.action ?? null) === action) return;
    if (action === null) presses.delete(id);
    else { presses.set(id, { action, order: ++order }); if (event) pulse(event); }
    feedback();onChange(read());
  }
  function releaseCapture(element, pointer) {
    if (pointer !== null && element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer);
  }
  function reset() {
    const p = padPointer, f = firePointer;
    padPointer = firePointer = null;
    clearPad();
    keys.clear(); presses.clear(); gamepadNeedsNeutral = true; gamepadDir = -1; feedback();
    onReset();
    releaseCapture(pad, p); releaseCapture(fireButton, f);
  }
  const editing = () => document.activeElement?.matches('input,select,textarea,button,[contenteditable]:not([contenteditable="false"])');
  window.addEventListener('keydown', event => {
    if (!active() || editing() || event.ctrlKey || event.metaKey || event.altKey || !(moveKeys.includes(event.code) || event.code === 'Space')) return;
    event.preventDefault();
    if (!event.repeat && !keys.has(event.code)) {keys.set(event.code, ++order);onChange(read());}
  });
  window.addEventListener('keyup', event => {
    if (keys.delete(event.code)) {event.preventDefault();onChange(read());}
  });
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  window.addEventListener('orientationchange', reset);
  window.screen.orientation?.addEventListener('change', reset);
  document.addEventListener('visibilitychange', reset);
  document.addEventListener('focusin', () => { if (editing()&&keys.size){keys.clear();onChange(read());} });
  window.addEventListener('gamepaddisconnected', reset);

  function showPad() {
    const rect = pad.getBoundingClientRect();
    // Keep the indicator readable even when pointer capture takes the thumb
    // beyond the surface. This clamp is visual only; input uses viewport pixels.
    const insetX = Math.min(44, pad.clientWidth / 2), insetY = Math.min(44, pad.clientHeight / 2);
    const x = Math.max(insetX, Math.min(pad.clientWidth - insetX, origin.x - rect.left - pad.clientLeft));
    const y = Math.max(insetY, Math.min(pad.clientHeight - insetY, origin.y - rect.top - pad.clientTop));
    pad.style.setProperty('--pad-x', `${x}px`);
    pad.style.setProperty('--pad-y', `${y}px`);
    const [dx, dy] = [[0,-1],[1,0],[0,1],[-1,0]][origin.dir] ?? [0,0];
    pad.style.setProperty('--knob-x', `${dx * FLOAT_TRAVEL}px`);
    pad.style.setProperty('--knob-y', `${dy * FLOAT_TRAVEL}px`);
    pad.dataset.direction = String(origin.dir);
    pad.setAttribute('data-engaged', '');
  }
  function clearPad() {
    origin = null;
    pad.removeAttribute('data-engaged');
    pad.removeAttribute('data-direction');
  }
  pad.addEventListener('pointerdown', event => {
    if (!active() || padPointer !== null || event.button !== 0) return;
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    padPointer = event.pointerId;
    origin = { x: event.clientX, y: event.clientY, dir: -1 };
    showPad();
  });
  pad.addEventListener('pointermove', event => {
    if (event.pointerId !== padPointer || !origin) return;
    origin = floatingPad(origin, event.clientX, event.clientY);
    showPad();
    setPress('pad', origin.dir < 0 ? null : String(origin.dir), event);
  });
  function endPad(event) {
    if (event.pointerId !== padPointer) return;
    padPointer = null; clearPad(); setPress('pad', null);
  }
  fireButton.addEventListener('pointerdown', event => {
    if (!active() || firePointer !== null || event.button !== 0) return;
    event.preventDefault();
    fireButton.setPointerCapture(event.pointerId);
    firePointer = event.pointerId;
    setPress('fire', 'fire', event);
  });
  function endFire(event) {
    if (event.pointerId !== firePointer) return;
    firePointer = null; setPress('fire', null);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    pad.addEventListener(name, endPad);
    fireButton.addEventListener(name, endFire);
  }
  // Focusable controls also work with Space/Enter without starting mouse capture.
  for (const button of buttons) {
    const id = 'key:' + button.dataset.control;
    button.addEventListener('keydown', event => {
      if (!active() || !['Space', 'Enter'].includes(event.code)) return;
      event.preventDefault(); if (!event.repeat) setPress(id, button.dataset.control);
    });
    button.addEventListener('keyup', event => {
      if (!['Space', 'Enter'].includes(event.code)) return;
      event.preventDefault(); setPress(id, null);
    });
    button.addEventListener('blur', () => setPress(id, null));
  }

  function read() {
    if (!active() || document.hidden || !document.hasFocus()) return neutral();
    let dir = -1, last = 0, fire = keys.has('Space');
    directions.forEach((aliases, i) => {
      const n = Math.max(...aliases.map(key => keys.get(key) ?? 0));
      if (n > last) { last = n; dir = i; }
    });
    for (const p of presses.values()) {
      if (p.action === 'fire') fire = true;
      else if (p.order > last) { last = p.order; dir = Number(p.action); }
    }
    let gamepad;
    try { gamepad = Array.from(navigator.getGamepads?.() ?? []).find(Boolean); } catch { /* Optional. */ }
    if (gamepad) {
      const dpad=[12,15,13,14].map(i=>!!gamepad.buttons[i]?.pressed);
      const x=gamepad.axes[0]??0,y=gamepad.axes[1]??0;
      const digital=dpad.some(Boolean);
      const moving=digital||Math.hypot(x,y)>.35;
      const shooting=!!(gamepad.buttons[0]?.pressed||gamepad.buttons[7]?.pressed);
      if(!moving&&!shooting)gamepadNeedsNeutral=false;
      if(!gamepadNeedsNeutral){
        // Digital controls take precedence over a noisy analog stick. Do not
        // override an actively held keyboard or touch direction either.
        gamepadDir=digital?(dpad[gamepadDir]?gamepadDir:dpad.indexOf(true)):
          moving?joystickDirection({left:-1,top:-1,width:2,height:2},x,y,gamepadDir):-1;
        if(dir<0)dir=gamepadDir;
        fire ||= shooting;
      }
    }
    return { dir, fire };
  }
  return { read, reset };
}
