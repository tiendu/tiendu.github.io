const transitions=Object.freeze({menu:['loading'],loading:['menu','ready','playing'],ready:['playing','menu','loading'],playing:['paused','result','menu','loading','ready'],paused:['playing','menu','loading','ready'],result:['menu','loading','ready','playing']});
export function createGameState(onChange){
  let state='menu';onChange(state);
  return {get current(){return state;},go(next){if(next===state)return;if(!transitions[state]?.includes(next))throw Error(`Invalid gameplay transition: ${state} -> ${next}`);state=next;onChange(state);}};
}
