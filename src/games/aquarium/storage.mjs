import { SAVE_VERSION } from "./model.mjs";
import { createHabitat, restoreHabitat, advanceClock } from "./habitat.mjs";
export const STORAGE_KEY = "aquarium-v5";
export const V4_STORAGE_KEY = "aquarium-v4";
export const V4_BACKUP_KEY = "aquarium-v4-backup";
export const V3_STORAGE_KEY = "aquarium-v3";
export const V3_BACKUP_KEY = "aquarium-v3-backup";
export const PREVIOUS_STORAGE_KEY = "aquarium-v2";
export const LEGACY_STORAGE_KEY = "aquarium-v1";
export const BACKUP_STORAGE_KEY = "aquarium-v5-backup";
export const BROKEN_STORAGE_KEY = "aquarium-v5-damaged";
const BACKUP_INTERVAL = 15 * 60 * 1000;

function parseSave(raw, now) {
  try { return restoreHabitat(JSON.parse(raw), now); } catch { return null; }
}
function futureSave(raw) {
  try { return JSON.parse(raw)?.version > SAVE_VERSION; } catch { return false; }
}

export function latestAquarium(storage, now = Date.now()) {
  try { return parseSave(storage?.getItem(STORAGE_KEY), now); } catch { return null; }
}

export function loadAquarium(storage, now = Date.now()) {
  try {
    if (!storage) throw new Error("unavailable");
    const candidates=[{key:STORAGE_KEY,backup:BACKUP_STORAGE_KEY},{key:V4_STORAGE_KEY,backup:V4_BACKUP_KEY},
      {key:V3_STORAGE_KEY,backup:V3_BACKUP_KEY},{key:PREVIOUS_STORAGE_KEY},{key:LEGACY_STORAGE_KEY}];
    let source=null,raw=null;
    for(const candidate of candidates){
      const value=storage.getItem(candidate.key);
      if(value!=null){source=candidate;raw=value;break;}
    }
    if(raw==null)return {state:createHabitat(now),warning:""};
    let state=parseSave(raw,now);
    if(!state&&source.backup&&!futureSave(raw)){
      state=parseSave(storage.getItem(source.backup),now);
      if(state){
        advanceClock(state,now,false);
        return {state,warning:"Recovered your tank from its automatic backup.",recovered:true};
      }
    }
    if (!state) return { state: createHabitat(now), warning: "Your saved tank could not be read. Export this session or explicitly reset the saved tank.", protectedSave: true };
    advanceClock(state, now, false);
    return { state, warning: "" };
  } catch {
    return { state: createHabitat(now), warning: "Browser storage is unavailable. This tank will not survive a reload." };
  }
}

export function saveAquarium(storage, state, { replace = false, now = Date.now() } = {}) {
  try {
    if (!storage) return false;
    const raw = storage.getItem(STORAGE_KEY);
    const current = parseSave(raw, now);
    const backup = parseSave(storage.getItem(BACKUP_STORAGE_KEY), now);
    if (!replace && current && current.revision > state.revision) return false;
    if (!replace && raw != null && !current && (futureSave(raw) || !backup)) return false;
    // Preserve the last unreadable save before recovering or explicitly replacing it.
    if (raw != null && !current) storage.setItem(BROKEN_STORAGE_KEY, raw);
    const revision = Math.max(state.revision, current?.revision ?? 0, backup?.revision ?? 0) + 1;
    const next = { ...state, revision, savedAt: now };
    const encoded = JSON.stringify(next);
    // Keep a separate previous snapshot, not a copy on every animation save.
    if (replace && current) storage.setItem(BACKUP_STORAGE_KEY, raw);
    else if (!backup || (current && now - backup.savedAt >= BACKUP_INTERVAL)) {
      storage.setItem(BACKUP_STORAGE_KEY, current ? raw : encoded);
    }
    storage.setItem(STORAGE_KEY, encoded);
    state.revision = revision;
    state.savedAt = now;
    return true;
  } catch { return false; }
}
