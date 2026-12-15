// Transport helpers deliberately own no game or DOM state.
import { roomSocketURL as sharedRoomSocketURL } from '../../shared/client/rooms.mjs';
export function roomSocketURL(backend,room){
 return sharedRoomSocketURL(backend,room,'tank');
}
export function sendRoomMessage(socket,message){
 if(socket?.readyState!==1||socket.bufferedAmount>=8192)return false;
 try{socket.send(JSON.stringify(message));return true;}catch{return false;}
}
export async function requestRoom(backend){
 const response=await fetch(backend+'/tank/rooms',{method:'POST'});
 if(!response.ok)throw Error('Room unavailable ('+response.status+')');return response.json();
}
