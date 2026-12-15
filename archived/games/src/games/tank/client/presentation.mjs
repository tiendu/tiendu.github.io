export function readPreferences(read) {
  let stored;
  try { stored = JSON.parse(read() ?? '{}'); } catch { stored = {}; }
  return { sound: stored?.sound === true, haptics: stored?.haptics === true, leftHanded: stored?.leftHanded === true };
}
export const objectiveText = stage => stage < 6 ? 'ELIMINATE ALL ENEMIES' : 'DESTROY ENEMY HQ';
export function stageAnnouncement(world, opening) {
  if (!world || world.status === 'over') return null;
  if (world.status === 'clear') return { title: `STAGE ${world.stage} CLEAR`, text: `NEXT ${world.stage + 1} · ${objectiveText(world.stage + 1)} · ${Math.max(1, Math.ceil(world.nextIn))}s` };
  return opening ? { title: `STAGE ${world.stage}`, text: objectiveText(world.stage) } : null;
}
// Snapshot freshness, NOT round-trip latency. No protocol changes required.
export function connectionStatus({ connected, joined, error, hasWorld, age }) {
  if (error) return 'OFFLINE';
  if (!connected) return joined ? 'RECONNECTING' : 'CONNECTING';
  if (hasWorld && age >= 1500) return 'SYNC DELAY';
  return 'LIVE';
}

export function stageResultRows(summary){
 if(!summary)return [];
 const seconds=Math.max(0,Math.floor(summary.seconds??0));
 return [['ENEMIES',summary.killed],['HQ',summary.hq],['LIVES LOST',summary.livesLost],['TIME',`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`],['RECOVERED',summary.livesRecovered??0],['BONUS',`+${summary.bonus}`],['SCORE',summary.score]];
}

// Native links retain their normal open-in-new-tab and keyboard behavior.
export function isSameTabClick(event){
 return !event.defaultPrevented&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;
}
export function exitPrompt(mode,world,action='leave'){
 const active=!!world&&world.status!=='over';
 if(mode==='solo'&&active)return action==='restart'?'Restart this solo game? Your current progress will be lost.':'Leave this solo game? Your current progress will be lost.';
 if(mode==='online')return active?'Leave this online match? The room can keep playing without you.':'Leave this online room?';
 return null;
}

// A rematch reuses the existing host-only start command. No new room required.
export function replayAvailability(mode, over, connected, host, me, onlineCount) {
 if (!over) return { visible:false, enabled:false, message:'' };
 if (mode==='solo') return { visible:true, enabled:true, message:'' };
 if (!connected) return { visible:false, enabled:false, message:'Reconnect to play again.' };
 if (!me || host!==me) return { visible:false, enabled:false, message:'Waiting for the host to start a rematch.' };
 return { visible:true, enabled:onlineCount>=2, message:onlineCount>=2?'':'Need two connected players.' };
}
