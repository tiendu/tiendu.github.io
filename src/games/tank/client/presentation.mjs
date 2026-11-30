export function readPreferences(read) {
  let stored;
  try { stored = JSON.parse(read() ?? '{}'); } catch { stored = {}; }
  return { sound: stored?.sound === true, haptics: stored?.haptics === true, leftHanded: stored?.leftHanded === true };
}
export const objectiveText = stage => stage < 6 ? 'ELIMINATE ALL ENEMIES' : 'DESTROY ENEMY HQ';
export function stageAnnouncement(world, opening) {
  if (!world || world.status === 'over') return null;
  if (world.status === 'clear') return { title: `NEXT STAGE ${world.stage + 1} · ${Math.max(1, Math.ceil(world.nextIn))}`, text: objectiveText(world.stage + 1) };
  return opening ? { title: `STAGE ${world.stage}`, text: objectiveText(world.stage) } : null;
}
// Snapshot freshness, NOT round-trip latency. No protocol changes required.
export function connectionStatus({ connected, joined, error, hasWorld, age }) {
  if (error) return 'OFFLINE';
  if (!connected) return joined ? 'RECONNECTING' : 'CONNECTING';
  if (hasWorld && age >= 1500) return 'SYNC DELAY';
  return 'LIVE';
}
