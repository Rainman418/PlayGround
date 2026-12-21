import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const ROOT = resolve(process.cwd());
const PORT = Number(process.env.PORT || 3002);
const rooms = new Map();
const roomBosses = new Map();
const clients = new Set();
const BOSS_MAX_HP = 1200;
const BOSS_RESPAWN_MS = 45000;

function getBoss(room) {
  let boss = roomBosses.get(room);
  if (!boss) {
    boss = { hp: BOSS_MAX_HP, max: BOSS_MAX_HP, alive: true, hitters: new Set(), timer: null };
    roomBosses.set(room, boss);
  }
  return boss;
}

function publicBoss(boss) {
  return { hp: boss.hp, max: boss.max, alive: boss.alive };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
};

function sendFrame(socket, opcode, payload) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x80 | opcode, data.length]);
  } else if (data.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(data.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(data.length), 2);
  }
  try { socket.write(Buffer.concat([header, data])); } catch {}
}

function send(client, message) {
  if (client?.socket && !client.socket.destroyed) sendFrame(client.socket, 0x1, JSON.stringify(message));
}

function roomClients(room) {
  return rooms.get(room) || new Set();
}

function broadcast(room, message, except = null) {
  for (const client of roomClients(room)) {
    if (client !== except) send(client, message);
  }
}

function cleanName(value) {
  return String(value || 'WANDERER').replace(/[^\w \-]/g, '').trim().slice(0, 14) || 'WANDERER';
}

function cleanRoom(value) {
  return String(value || 'GLOAMING').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12) || 'GLOAMING';
}

function cleanClass(value) {
  return ['knight', 'stalker', 'warlock'].includes(value) ? value : 'knight';
}

function publicPeer(client) {
  return {
    id: client.id,
    name: client.name,
    cls: client.cls,
    state: client.state || { x: 0, y: 0, z: 8, ry: 0, hp: 100, blocking: false },
  };
}

function leaveRoom(client) {
  if (!client.room) return;
  const room = client.room;
  const members = rooms.get(room);
  if (members) {
    members.delete(client);
    if (members.size === 0) {
      rooms.delete(room);
      const boss = roomBosses.get(room);
      if (boss?.timer) clearTimeout(boss.timer);
      roomBosses.delete(room);
    }
  }
  broadcast(room, { t: 'peer-leave', id: client.id, name: client.name }, client);
  client.room = null;
}

function cleanup(client) {
  if (!client || client.closed) return;
  client.closed = true;
  clients.delete(client);
  leaveRoom(client);
  try { client.socket.destroy(); } catch {}
}

function handleMessage(client, raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (!msg || typeof msg !== 'object') return;

  if (msg.t === 'join') {
    leaveRoom(client);
    const room = cleanRoom(msg.room);
    const members = roomClients(room);
    if (members.size >= 10) {
      send(client, { t: 'full', room });
      return;
    }
    client.room = room;
    client.id = randomUUID();
    client.name = cleanName(msg.name);
    client.cls = cleanClass(msg.cls);
    client.state = { x: 0, y: 0, z: 8, ry: 0, hp: 100, blocking: false };
    members.add(client);
    rooms.set(room, members);
    const boss = getBoss(room);
    send(client, {
      t: 'welcome',
      id: client.id,
      room,
      peers: [...members].filter((member) => member !== client).map(publicPeer),
      boss: publicBoss(boss),
    });
    broadcast(room, { t: 'peer-join', peer: publicPeer(client) }, client);
    console.log(`[room ${room}] ${client.name} joined (${members.size}/10)`);
    return;
  }

  if (!client.room) return;

  if (msg.t === 'state') {
    const state = {
      x: Number.isFinite(Number(msg.x)) ? Math.max(-200, Math.min(200, Number(msg.x))) : 0,
      y: Number.isFinite(Number(msg.y)) ? Math.max(-20, Math.min(40, Number(msg.y))) : 0,
      z: Number.isFinite(Number(msg.z)) ? Math.max(-200, Math.min(200, Number(msg.z))) : 8,
      ry: Number.isFinite(Number(msg.ry)) ? Number(msg.ry) : 0,
      hp: Number.isFinite(Number(msg.hp)) ? Math.max(0, Math.min(100, Number(msg.hp))) : 100,
      blocking: Boolean(msg.blocking),
    };
    client.state = state;
    broadcast(client.room, { t: 'state', peer: { id: client.id, name: client.name, cls: client.cls, ...state } }, client);
    return;
  }

  if (msg.t === 'chat') {
    const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!text) return;
    broadcast(client.room, { t: 'chat', id: client.id, name: client.name, text }, client);
    return;
  }

  if (msg.t === 'action') {
    const action = ['attack', 'heavy', 'dodge', 'jump', 'skill'].includes(msg.action) ? msg.action : null;
    if (action) broadcast(client.room, { t: 'action', id: client.id, action }, client);
    return;
  }

  if (msg.t === 'boss-hit') {
    const boss = getBoss(client.room);
    const damage = Math.round(Number(msg.damage) || 0);
    if (!Number.isFinite(damage) || damage <= 0) return;
    if (!boss.alive) {
      send(client, { t: 'boss-state', ...publicBoss(boss) });
      return;
    }
    const applied = Math.max(1, Math.min(180, damage));
    boss.hitters.add(client.id);
    boss.hp = Math.max(0, boss.hp - applied);
    broadcast(client.room, { t: 'boss-hit', id: client.id, damage: applied });
    if (boss.hp <= 0) {
      boss.alive = false;
      const hitters = [...boss.hitters];
      boss.hitters.clear();
      broadcast(client.room, { t: 'boss-dead', hitters });
      console.log(`[room ${client.room}] Hollow Crown slain by ${hitters.length} wanderer(s)`);
      boss.timer = setTimeout(() => {
        boss.timer = null;
        boss.alive = true;
        boss.hp = boss.max;
        broadcast(client.room, { t: 'boss-respawn' });
        console.log(`[room ${client.room}] Hollow Crown respawned`);
      }, BOSS_RESPAWN_MS);
      boss.timer.unref?.();
    }
    return;
  }

  if (msg.t === 'leave') {
    leaveRoom(client);
    send(client, { t: 'left' });
  }
}

function parseFrames(client, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);
  while (client.buffer.length >= 2) {
    const first = client.buffer[0];
    const second = client.buffer[1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let length = second & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (client.buffer.length < 4) return;
      length = client.buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (client.buffer.length < 10) return;
      const hi = client.buffer.readUInt32BE(2);
      const lo = client.buffer.readUInt32BE(6);
      length = hi * 2 ** 32 + lo;
      offset = 10;
    }
    if (length > 1024 * 1024) { cleanup(client); return; }
    const maskLength = masked ? 4 : 0;
    if (client.buffer.length < offset + maskLength + length) return;
    const mask = masked ? client.buffer.subarray(offset, offset + 4) : null;
    offset += maskLength;
    let payload = client.buffer.subarray(offset, offset + length);
    if (masked) {
      payload = Buffer.from(payload);
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    }
    client.buffer = client.buffer.subarray(offset + length);

    if (opcode === 0x8) { cleanup(client); return; }
    if (opcode === 0x9) { sendFrame(client.socket, 0xa, payload); continue; }
    if (opcode === 0xa) continue;
    if (opcode === 0x1) handleMessage(client, payload.toString('utf8'));
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        ok: true,
        rooms: [...rooms.entries()].map(([id, members]) => ({
          id,
          players: members.size,
          boss: publicBoss(getBoss(id)),
        })),
      }));
      return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const file = resolve(ROOT, '.' + pathname);
    if (file !== ROOT && !file.startsWith(ROOT + '/')) { res.writeHead(403); res.end('Forbidden'); return; }
    const info = await stat(file);
    if (!info.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '',
    '',
  ].join('\r\n'));
  socket.setNoDelay(true);
  const client = { socket, buffer: Buffer.alloc(0), id: null, room: null, name: null, cls: null, state: null, closed: false };
  clients.add(client);
  socket.on('data', (chunk) => parseFrames(client, chunk));
  socket.on('close', () => cleanup(client));
  socket.on('error', () => cleanup(client));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ASHENVEIL relay listening on http://0.0.0.0:${PORT}`);
  console.log('Rooms support up to 10 players; WebSocket endpoint: /ws');
});

process.on('SIGTERM', () => {
  for (const client of clients) cleanup(client);
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => process.exit(0));
