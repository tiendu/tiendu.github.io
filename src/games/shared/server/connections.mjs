// Cloudflare-style sockets with serialized attachments. No game or host policy.
export function onlineSockets(sockets) {
  return sockets.filter(ws => ws.readyState === 1 && ws.deserializeAttachment()?.id);
}

// The caller owns identity validation and disconnect/presence reconciliation.
export function replacePlayerSocket(sockets, current, id) {
  for (const old of sockets) {
    if (old !== current && old.deserializeAttachment()?.id === id)
      old.close(1000, 'Reconnected elsewhere');
  }
}

// Preserve the fixed one-second window and game-specific message budget.
// The caller owns JSON parsing, error messages, and socket close policy.
export function countMessage(ws, raw, limit, now = Date.now()) {
  const peer = ws.deserializeAttachment();
  if (!peer) return null;
  if (now - peer.at >= 1000) {
    peer.at = now;
    peer.count = 0;
  }
  peer.count++;
  ws.serializeAttachment(peer);
  return typeof raw === 'string' && raw.length <= 512 && peer.count <= limit
    ? peer : null;
}

// Only public identity fields; never copy reconnect keys or game-private data.
export function publicRoster(players, online) {
  return players.map(({ id, name }) => ({ id, name, online: online.has(id) }));
}
