import test from 'node:test';
import assert from 'node:assert/strict';
import { ROOM_TTL } from '../server/constants.mjs';
import { pruneLeases, reserveRoom } from '../server/admission.mjs';
import { onlineSockets, replacePlayerSocket, countMessage, publicRoster } from '../server/connections.mjs';
import { roomSocketURL } from '../client/rooms.mjs';

function socket(attachment, readyState = 1) {
  return {
    readyState, attachment, closed: null,
    deserializeAttachment() { return structuredClone(this.attachment); },
    serializeAttachment(value) { this.attachment = structuredClone(value); },
    close(code, reason) { this.closed = { code, reason }; this.readyState = 2; },
  };
}

test('room admission keeps the one-hour lease, game tag and capacity', () => {
  const leases = {};
  const first = reserveRoom(leases, 1, 1000, 'six');
  assert.match(first.room, /^\d{6}$/);
  assert.deepEqual(leases[first.room], { id: first.id, expires: 1000 + ROOM_TTL, game: 'six' });
  assert.equal(ROOM_TTL, 3600000);
  assert.equal(reserveRoom(leases, 1, 1001), null);
  pruneLeases(leases, 1000 + ROOM_TTL);
  assert.deepEqual(leases, {});
  const number = reserveRoom(leases, 1, 5000);
  assert.equal(Object.hasOwn(leases[number.room], 'game'), false);
});

test('only open authenticated sockets count as online', () => {
  const a = socket({ id: 'a' }), b = socket({ id: 'b' }, 2);
  assert.deepEqual(onlineSockets([a, b, socket({ at: 0 }), socket(null)]), [a]);
});

test('reconnect replaces only the old sockets belonging to the same player', () => {
  const old = socket({ id: 'a' }), current = socket({ id: 'a' });
  const other = socket({ id: 'b' }), pending = socket({ at: 0 });
  replacePlayerSocket([old, current, other, pending], current, 'a');
  assert.deepEqual(old.closed, { code: 1000, reason: 'Reconnected elsewhere' });
  assert.equal(current.closed, null);
  assert.equal(other.closed, null);
  assert.equal(pending.closed, null);
});

test('message budgets preserve attachment metadata and reset at one second', () => {
  for (const limit of [16, 40]) {
    const ws = socket({ id: 'a', at: 0, count: 0, network: 2 });
    for (let i = 0; i < limit; i++) assert.ok(countMessage(ws, '{}', limit, 999));
    assert.equal(countMessage(ws, '{}', limit, 999), null);
    assert.equal(ws.attachment.count, limit + 1);
    assert.deepEqual(countMessage(ws, 'x'.repeat(512), limit, 1000), { id: 'a', at: 1000, count: 1, network: 2 });
    assert.equal(countMessage(ws, 'x'.repeat(513), limit, 1001), null);
    assert.equal(countMessage(ws, new Uint8Array(1), limit, 1001), null);
  }
  assert.equal(countMessage(socket(null), '{}', 16, 0), null);
});

test('public roster does not expose private fields or mutate players', () => {
  const players = [{ id: 'a', name: 'Alice', key: 'secret', cards: [1] }, { id: 'b', name: 'Bob', token: 'private' }];
  const before = structuredClone(players);
  assert.deepEqual(publicRoster(players, new Set(['a'])), [
    { id: 'a', name: 'Alice', online: true }, { id: 'b', name: 'Bob', online: false },
  ]);
  assert.deepEqual(players, before);
});

test('room URLs preserve game routes and local development', () => {
  assert.equal(roomSocketURL('https://example.com', '001234').href, 'wss://example.com/rooms/001234');
  for (const game of ['mines', 'six', 'tank', 'blackjack']) {
    assert.equal(roomSocketURL('http://localhost:8787/', '001234', game).href, `ws://localhost:8787/${game}/rooms/001234`);
    assert.equal(roomSocketURL('https://example.com/api', '001234', game).href, `wss://example.com/api/${game}/rooms/001234`);
  }
});
