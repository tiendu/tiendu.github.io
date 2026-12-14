// Portable puzzle token: exact ordered node paths plus a witness action journal.
// A token is data, not arbitrary code or a promise that the puzzle is valid.
const tags={easy:'E',medium:'M',hard:'H',evil:'X'},levels=Object.fromEntries(Object.entries(tags).map(([d,t])=>[t,d]));
const kinds=['shift','escape','straighten'];
export const isPortable=id=>typeof id==='string'&&id.length<=2048&&/^(?:U3-[EMH]|U4-X)-[A-Za-z0-9_-]+$/.test(id);
export function encodePuzzle({d,paths,moves}){
 if(!tags[d]||paths.length>64||moves.length>512)throw Error('Portable puzzle limits');
 const bytes=[paths.length];for(const p of paths){if(p.length<2||p.length>255)throw Error('Invalid strand');bytes.push(p.length);for(const n of p){if(!Number.isInteger(n)||n<0||n>=512)throw Error('Invalid node');bytes.push(n>>8,n&255);}}
 bytes.push(moves.length>>8,moves.length&255);for(const m of moves){const k=kinds.indexOf(m.kind);if(k<0||!Number.isInteger(m.id)||m.id<0||m.id>=paths.length)throw Error('Invalid move');bytes.push(m.id*4+k);}
 const id=`${d==='evil'?'U4':'U3'}-${tags[d]}-${btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}`;
 if(!isPortable(id))throw Error('Portable puzzle too large');return id;
}
export function decodePuzzle(id){
 if(!isPortable(id))throw Error('Invalid puzzle token');
 const raw=id.slice(5),bytes=Uint8Array.from(atob(raw.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));let i=0;
 const take=()=>{if(i>=bytes.length)throw Error('Truncated puzzle');return bytes[i++];},count=take(),paths=[],used=new Set();if(count<1||count>64)throw Error('Invalid strand count');
 for(let j=0;j<count;j++){const n=take(),p=[];if(n<2)throw Error('Invalid strand');for(let k=0;k<n;k++){const v=take()*256+take();if(v>=512||used.has(v))throw Error('Invalid node');used.add(v);p.push(v);}paths.push(p);}
 const countMoves=take()*256+take(),moves=[];if(!countMoves||countMoves>512)throw Error('Invalid witness');for(let j=0;j<countMoves;j++){const v=take(),id=v>>2;if(id>=count)throw Error('Invalid move');moves.push({id,kind:kinds[v&3]});}
 const row={id,d:levels[id[3]],paths,moves};if(i!==bytes.length||encodePuzzle(row)!==id)throw Error('Noncanonical token');return row;
}
export function seedLabel(id){if(!isPortable(id))return id;let h=2166136261;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);return `${id.slice(0,4)}-${(h>>>0).toString(16).padStart(8,'0')}`;}
