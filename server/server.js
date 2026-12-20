// QueGenius server: serves the TV screen and phone web app, relays game messages per room,
// and proxies Open Trivia DB. All game logic runs in the TV page (web/tv.js); this only routes.
//
//   node server.js                 → http://localhost:8765/tv  (TV)   ·  http://localhost:8765/  (phones)
//   MOCK=1 node server.js          → built-in sample questions instead of Open Trivia DB
//   /api/song/<deezer id>          → fresh 30 s preview for the 'Raad het nummer' rounds
//   /api/market…                   → marketplace of uploaded quizzes (server/market.js; DATABASE_URL = Postgres)
//   /maken, /agents.md             → upload page, and the question format for people and AI agents
//   PUBLIC_URL=https://quizavond.sep.dev → URL shown on the TV / in the QR code (default: the TV page's own origin)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const market = require('./market');

const PORT = +process.env.PORT || 8765;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || null;
const WEB = process.env.WEB_DIR || path.join(__dirname, '..', 'web');
const MAX_ROOMS = +process.env.MAX_ROOMS || 100;
const ROOM_TTL_MS = 15 * 60 * 1000; // keep a room this long after its TV disconnects
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O: easy to read off a TV
const OTDB_FILES = new Set(['api.php', 'api_token.php', 'api_category.php', 'api_count.php']);
const MIME = { '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2' };

const log = (...a) => console.log(new Date().toISOString(), ...a);

/* ---------------- HTTP ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/healthz') return send(res, 200, 'text/plain', 'ok');
    if (p === '/api/config') return send(res, 200, 'application/json', JSON.stringify({ publicUrl: PUBLIC_URL }));
    if (p.startsWith('/api/otdb/')) {
      const file = p.slice('/api/otdb/'.length);
      if (!OTDB_FILES.has(file)) return send(res, 404, 'text/plain', 'Not found');
      const body = process.env.MOCK ? JSON.stringify(mock(file, url.searchParams)) : await otdb(file, url.search);
      return send(res, 200, 'application/json', body, { 'Cache-Control': 'no-store' });
    }
    const dz = p.match(/^\/api\/song\/(\d{1,12})$/);
    if (dz) {
      const song = await deezerTrack(dz[1]);
      if (!song) return send(res, 404, 'application/json', '{}');
      return send(res, 200, 'application/json', JSON.stringify(song), { 'Cache-Control': 'no-store' });
    }
    if (await market.handle(req, res, p, (status, o) => send(res, status, 'application/json', JSON.stringify(o), { 'Cache-Control': 'no-store' }))) return;
    if (p === '/maken' || p === '/maken/') return file(res, 'maken.html');
    if (p === '/agents.md' || p === '/llms.txt') return file(res, 'agents.md');
    if (p === '/tv' || p === '/tv/') return file(res, 'tv.html');
    if (p === '/' || /^\/[A-Za-z]{4}\/?$/.test(p)) return file(res, 'index.html'); // /ABCD → phone page for room ABCD
    const bank = p.match(/^\/vragen\/([a-z-]+)\.json$/); // Dutch question bank: one file per category
    if (bank) return file(res, path.join('vragen', bank[1].replace(/[^a-z-]/g, '') + '.json'));
    const img = p.match(/^\/(logos|vlaggen|vogels|dieren)\/([a-z0-9-]+)\.(png|jpg)$/); // self-hosted logo, flag and bird images
    if (img) return file(res, path.join(img[1], img[2] + '.' + img[3]));
    const name = decodeURIComponent(p).replace(/^\/+/, '');
    if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) return send(res, 404, 'text/plain', 'Not found');
    return file(res, name);
  } catch (e) {
    log('http error', p, e.message);
    send(res, 502, 'text/plain', 'Error');
  }
});

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(body);
}
function file(res, name) {
  fs.readFile(path.join(WEB, name), (err, data) => {
    if (err) return send(res, 404, 'text/plain', 'Not found');
    send(res, 200, MIME[path.extname(name)] || 'application/octet-stream', data, { 'Cache-Control': 'no-cache' });
  });
}

// Open Trivia DB allows 1 request per 5 s per IP. Every room shares this server's IP, so queue the calls.
let otdbChain = Promise.resolve();
let otdbLast = 0;
function otdb(file, search) {
  const run = async () => {
    const wait = otdbLast + 5100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    otdbLast = Date.now();
    const r = await fetch(`https://opentdb.com/${file}${search}`, { headers: { 'User-Agent': 'QueGenius/1.0' }, signal: AbortSignal.timeout(10000) });
    return r.text();
  };
  const result = otdbChain.then(run, run);
  otdbChain = result.catch(() => {});
  return result;
}

// Fresh 30-second preview URL for a Deezer track (their preview links expire, so they're looked up per game).
const songCache = new Map(); // id -> { at, song }
async function deezerTrack(id) {
  const hit = songCache.get(id);
  if (hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.song;
  const r = await fetch(`https://api.deezer.com/track/${id}`, { headers: { 'User-Agent': 'QueGenius/1.0' }, signal: AbortSignal.timeout(8000) });
  const t = await r.json();
  const song = t && t.preview ? { preview: t.preview, cover: t.album && t.album.cover_medium } : null;
  if (songCache.size > 2000) songCache.clear();
  songCache.set(id, { at: Date.now(), song });
  return song;
}

/* ---------------- Rooms & relay ---------------- */
// room: { code, key, tv: ws|null, players: Map<id, ws>, nextId, goneAt }
const rooms = new Map();
const safe = (ws, s) => { try { if (ws && ws.readyState === 1) ws.send(s); } catch {} };
const json = (o) => JSON.stringify(o);

function newCode() {
  for (let i = 0; i < 1000; i++) {
    let c = '';
    for (let j = 0; j < 4; j++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  throw new Error('no free room codes');
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  if (q.get('role') === 'tv') onTv(ws, q);
  else onPlayer(ws, q);
});

function onTv(ws, q) {
  // Resume the same room after a reload or app restart, so phones stay connected.
  const want = (q.get('room') || '').toUpperCase(), wantKey = q.get('key') || '';
  let room = rooms.get(want);
  if (!room || !wantKey || !timingSafeEq(wantKey, room.key)) {
    if (rooms.size >= MAX_ROOMS) { safe(ws, json({ t: 'full' })); return ws.close(); }
    // After a server restart the TV asks for its old room: give it back (same code), so phones can find it again.
    const revive = !room && /^[A-Z]{4}$/.test(want) && /^[0-9a-f]{32}$/.test(wantKey);
    const code = revive ? want : newCode();
    room = { code, key: revive ? wantKey : crypto.randomBytes(16).toString('hex'), tv: null, players: new Map(), nextId: 1, goneAt: null };
    rooms.set(code, room);
    log('room created', code, 'rooms:', rooms.size);
  }
  if (room.tv && room.tv !== ws) { const old = room.tv; room.tv = null; old.close(); }
  room.tv = ws;
  room.goneAt = null;
  safe(ws, json({ t: 'room', code: room.code, key: room.key }));
  room.players.forEach((p) => safe(p, '{"t":"tvreset"}'));

  ws.on('message', (buf) => {
    let o; try { o = JSON.parse(buf); } catch { return; }
    if (!o || o.d == null) return;
    const s = json(o.d);
    if (o.t === 'send') safe(room.players.get(o.id), s);
    else if (o.t === 'bcast') room.players.forEach((p) => safe(p, s));
  });
  ws.on('close', () => {
    if (room.tv !== ws) return;
    room.tv = null;
    room.goneAt = Date.now();
    room.players.forEach((p) => safe(p, '{"t":"tvgone"}'));
  });
}

function onPlayer(ws, q) {
  const room = rooms.get((q.get('room') || '').toUpperCase());
  if (!room) { safe(ws, '{"t":"noroom"}'); return ws.close(); }
  if (room.players.size >= 60) { safe(ws, '{"t":"full"}'); return ws.close(); }
  const id = room.nextId++;
  room.players.set(id, ws);
  safe(ws, json({ t: 'hello', room: room.code, tv: !!room.tv }));
  safe(room.tv, json({ t: 'open', id }));
  ws.on('message', (buf) => {
    let o; try { o = JSON.parse(buf); } catch { return; }
    if (o && o.type === 'ping') return safe(ws, '{"t":"pong"}'); // lets the phone notice a dead connection
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    safe(room.tv, json({ t: 'msg', id, d: o }));
  });
  ws.on('close', () => {
    room.players.delete(id);
    safe(room.tv, json({ t: 'close', id }));
  });
}

function timingSafeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Heartbeat (drops dead sockets) and room cleanup.
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  });
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.tv && room.goneAt && now - room.goneAt > ROOM_TTL_MS) {
      room.players.forEach((p) => { safe(p, '{"t":"noroom"}'); p.close(); });
      rooms.delete(code);
      log('room closed', code, 'rooms:', rooms.size);
    }
  }
}, 30000).unref();

server.listen(PORT, () => log(`QueGenius on :${PORT}  ·  TV: /tv  ·  phones: /`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { wss.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });

/* ---------------- Sample questions (MOCK=1) ---------------- */
function mock(file, params) {
  if (file === 'api_token.php') return { response_code: 0, token: 'mocktoken' };
  const enc = encodeURIComponent;
  const base = [
    ['Geography', 'What is the capital of Australia?', 'Canberra', ['Sydney', 'Melbourne', 'Perth']],
    ['Science & Nature', 'What is the chemical symbol for gold?', 'Au', ['Ag', 'Gd', 'Go']],
    ['History', 'In which year did the Berlin Wall fall?', '1989', ['1991', '1985', '1979']],
    ['Animals', 'The platypus is a mammal.', 'True', ['False'], 'boolean'],
    ['Entertainment: Music', 'Which band released the album "Abbey Road"?', 'The Beatles', ['The Rolling Stones', 'Pink Floyd', 'Queen']],
    ['Sports', 'How many players does a football (soccer) team have on the field?', '11', ['10', '12', '9']],
    ['Science: Computers', 'What does "HTTP" stand for?', 'Hypertext Transfer Protocol', ['High Transfer Text Protocol', 'Hyperlink Text Transport Program', 'Home Tool Transfer Protocol']],
    ['Geography', 'The Netherlands has more bicycles than people.', 'True', ['False'], 'boolean'],
  ];
  const n = Math.min(+params.get('amount') || 10, 50);
  const results = Array.from({ length: n }, (_, i) => {
    const [cat, q, c, inc, type = 'multiple'] = base[i % base.length];
    return { type, difficulty: ['easy', 'medium', 'hard'][i % 3], category: enc(cat), question: enc(q), correct_answer: enc(c), incorrect_answers: inc.map(enc) };
  });
  return { response_code: 0, results };
}
