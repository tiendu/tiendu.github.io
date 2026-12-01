const directions = [
  ['KeyW', 'ArrowUp'], ['KeyD', 'ArrowRight'],
  ['KeyS', 'ArrowDown'], ['KeyA', 'ArrowLeft'],
];
const moveKeys = directions.flat();
const neutral = () => ({ dir: -1, fire: false });

// Analog gamepad stick only. Touch uses the digital inverted T below.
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

// Match the 3-column, 2-row inverted T. Empty top corners and outside are neutral.
// Pointer capture lets a thumb roll between keys without a new press.
export function dpadDirection(rect, x, y) {
  if (!(rect.width > 0 && rect.height > 0)) return -1;
  const col = Math.floor((x - rect.left) / rect.width * 3);
  const row = Math.floor((y - rect.top) / rect.height * 2);
  if (row === 0 && col === 1) return 0;
  if (row === 1 && col === 2) return 1;
  if (row === 1 && col === 1) return 2;
  if (row === 1 && col === 0) return 3;
  return -1;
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
  const pad = root.querySelector('[data-dpad]');
  const fireButton = root.querySelector('[data-control="fire"]');
  const buttons = [...root.querySelectorAll('[data-control]')];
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
    if (old?.action === action) return;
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

  function updatePad(event) {
    const dir = dpadDirection(pad.getBoundingClientRect(), event.clientX, event.clientY);
    setPress('pad', dir < 0 ? null : String(dir), event);
  }
  pad.addEventListener('pointerdown', event => {
    if (!active() || padPointer !== null || event.button !== 0) return;
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    padPointer = event.pointerId;
    updatePad(event);
  });
  pad.addEventListener('pointermove', event => {
    if (event.pointerId === padPointer) updatePad(event);
  });
  function endPad(event) {
    if (event.pointerId !== padPointer) return;
    padPointer = null; setPress('pad', null);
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
