// Only URL construction is shared; each game owns its protocol and reconnect policy.
// Number passes its backend origin because its routes are rooted at /rooms.
export function roomSocketURL(backend, room, game = '') {
  const url = new URL(backend);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = url.pathname.replace(/\/$/, '') + (game ? `/${game}` : '') + `/rooms/${room}`;
  return url;
}
