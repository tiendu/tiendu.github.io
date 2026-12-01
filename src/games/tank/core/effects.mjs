export function effect(g,x,y,type,detail={}){g.effects.push({id:g.nextId++,x,y,type,ttl:.35,...detail});}
