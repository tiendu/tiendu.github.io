import { ROOM_TTL } from './constants.mjs';

// expires is null while at least one authenticated human is connected.
// On the first observation of an empty legacy room, start a fresh idle window:
// the old absolute deadline tells us nothing about when its last player left.
export function syncIdleExpiry(room, occupied, now = Date.now()) {
  const before = room.expires, legacy = room.idleTTL !== true;
  room.idleTTL = true;
  if (occupied) room.expires = null;
  else if (legacy || !Number.isFinite(before)) room.expires = now + ROOM_TTL;
  return legacy || before !== room.expires;
}
export const roomExpired = (room, now = Date.now()) =>
  Number.isFinite(room.expires) && room.expires <= now;

// A null deadline cancels the alarm rather than scheduling an epoch/Infinity.
export function nextDeadline(...deadlines) {
  const finite = deadlines.filter(Number.isFinite);
  return finite.length ? Math.min(...finite) : null;
}
export async function scheduleRoom(storage, deadline) {
  if (deadline === null) await storage.deleteAlarm();
  else await storage.setAlarm(deadline);
}

// Called only inside the room's serialized queue. Unauthenticated sockets
// never count as occupancy. Close expired rooms even if an alarm was delayed.
export async function loadLiveRoom(ctx, occupied, save, now = Date.now()) {
  const room = await ctx.storage.get('room');
  if (!room) return null;
  const wasIdle = room.expires !== null;
  const changed = syncIdleExpiry(room, occupied, now);
  if (roomExpired(room, now)) {
    for (const ws of ctx.getWebSockets()) {
      try { ws.close(1001, 'Room expired'); } catch { /* already closed */ }
    }
    await ctx.storage.deleteAll();
    await ctx.storage.deleteAlarm();
    return null;
  }
  if (changed) await save(room, wasIdle);
  return room;
}
