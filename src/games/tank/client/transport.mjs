// Transport helpers deliberately own no game or DOM state.
export function roomSocketURL(backend,room){
 const url=new URL(backend);url.protocol=url.protocol==='https:'?'wss:':'ws:';
 url.pathname=url.pathname.replace(/\/$/,'')+'/tank/rooms/'+room;return url;
}
export function sendRoomMessage(socket,message){
 if(socket?.readyState!==1||socket.bufferedAmount>=8192)return false;
 try{socket.send(JSON.stringify(message));return true;}catch{return false;}
}
export async function requestRoom(backend){
 const response=await fetch(backend+'/tank/rooms',{method:'POST'});
 if(!response.ok)throw Error('Room unavailable ('+response.status+')');return response.json();
}
