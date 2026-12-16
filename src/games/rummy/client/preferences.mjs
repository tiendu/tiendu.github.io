const KEY='rummy-preferences';
export const defaults=Object.freeze({suggest:true,hints:true,animations:true});
export function normalizePreferences(value){return Object.fromEntries(Object.entries(defaults).map(([key,fallback])=>[key,typeof value?.[key]==='boolean'?value[key]:fallback]));}
export function loadPreferences(storage){try{return normalizePreferences(JSON.parse((storage??globalThis.localStorage).getItem(KEY)));}catch{return {...defaults};}}
export function savePreferences(value,storage){try{(storage??globalThis.localStorage).setItem(KEY,JSON.stringify(normalizePreferences(value)));}catch{/* Private mode or unavailable storage. */}}
