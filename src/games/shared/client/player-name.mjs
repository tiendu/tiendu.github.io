import {cleanName} from '../server/name.mjs';

// Only names explicitly accepted by the player are persisted. No generated name.
export function loadPlayerName(game, storage) {
  try { return cleanName((storage ?? globalThis.localStorage).getItem(`${game}-display-name`)); }
  catch { return ''; }
}

// Run before allocating a room, opening a socket or starting a local match.
export function requirePlayerName(field, report, game, storage) {
  const name = cleanName(field.value);
  if (!name) {
    field.setAttribute('aria-invalid', 'true');
    report('Enter your name (1–16 characters).');
    field.focus();
    return '';
  }
  field.removeAttribute('aria-invalid');
  field.value = name;
  try { (storage ?? globalThis.localStorage).setItem(`${game}-display-name`, name); }
  catch { /* Storage is optional; an entered name is still valid. */ }
  return name;
}
