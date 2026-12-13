'use strict';
// Backend for the dance community app: accounts, synced progress, shared chat with moderation,
// feedback and an owner panel. One process, one SQLite file, no external services.
// Run: OWNER_KEY=<long secret> node server/server.js   (Node 22.13 or newer)

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const scrypt = promisify(crypto.scrypt);

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.join(__dirname, '..');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'app.db');
const OWNER_KEY = process.env.OWNER_KEY || '';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const SESSION_DAYS = 60;
const MAX_BODY = 256 * 1024;

// Topic and class ids come from the same content file the app uses.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8'), sandbox);
const CONTENT = sandbox.window.CONTENT;
const TOPIC_IDS = new Set(CONTENT.topics.map((t) => t.id));
const CLASS_IDS = new Set(CONTENT.classes.map((c) => c.id));
const EMBED_HOSTS = ['rutube.ru', 'vk.com', 'vkvideo.ru', 'www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'];

if (DB_PATH !== ':memory:') { fs.mkdirSync(path.dirname(DB_PATH), { recursive: true }); }
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
    active INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY, note TEXT NOT NULL DEFAULT '', used_by INTEGER REFERENCES members(id) ON DELETE SET NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, topic TEXT NOT NULL, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    text TEXT NOT NULL, created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS messages_topic ON messages(topic, id);
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    reporter_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL, UNIQUE(message_id, reporter_id)
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY, member_id INTEGER REFERENCES members(id) ON DELETE SET NULL, about TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

const now = () => new Date().toISOString();
db.prepare('DELETE FROM sessions WHERE created_at < ?').run(new Date(Date.now() - SESSION_DAYS * 864e5).toISOString());
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const getSetting = (key, fallback) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : fallback; };
const setSetting = (key, value) => db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (message, status = 400) => { throw new HttpError(status, message); };

// Sliding-window rate limit kept in memory: enough for one small server.
const hits = new Map();
function limit(key, max, windowMs) {
  const t = Date.now(), list = (hits.get(key) || []).filter((x) => t - x < windowMs);
  if (list.length >= max) { bad('Слишком много попыток. Попробуйте немного позже.', 429); }
  list.push(t); hits.set(key, list);
}
setInterval(() => { const t = Date.now(); for (const [k, v] of hits) { if (!v.some((x) => t - x < 3600e3)) { hits.delete(k); } } }, 600e3).unref();

function text(value, name, min, max) {
  if (typeof value !== 'string') { bad(name + ': нужно заполнить.'); }
  const v = value.trim();
  if (v.length < min) { bad(name + ': нужно заполнить.'); }
  if (v.length > max) { bad(name + ': слишком длинно.'); }
  return v;
}
async function hashPassword(password, salt) { return (await scrypt(password, salt, 64)).toString('hex'); }
function checkPassword(p) { if (typeof p !== 'string' || p.length < 8 || p.length > 200) { bad('Пароль должен быть не короче 8 символов.'); } return p; }
function newSession(memberId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token_hash, member_id, created_at) VALUES(?, ?, ?)').run(sha(token), memberId, now());
  return token;
}
const publicMember = (m) => ({ id: m.id, name: m.name, email: m.email, role: m.role });
function parseState(raw) { try { const s = JSON.parse(raw); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; } }

function auth(req, role) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!/^[0-9a-f]{64}$/.test(token)) { bad('Войдите в аккаунт.', 401); }
  const cutoff = new Date(Date.now() - SESSION_DAYS * 864e5).toISOString();
  const m = db.prepare('SELECT m.* FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ? AND s.created_at > ?').get(sha(token), cutoff);
  if (!m || !m.active) { bad('Войдите в аккаунт.', 401); }
  if (role && m.role !== role) { bad('Недостаточно прав.', 403); }
  m.token = token;
  return m;
}

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

const VERSION = require('../package.json').version;
route('GET', /^\/api\/health$/, () => ({ ok: true, version: VERSION, inviteRequired: !!getSetting('inviteRequired', false) }));

route('POST', /^\/api\/register$/, async ({ body, ip }) => {
  limit('reg:all', 300, 3600e3);
  limit('reg:' + ip, 40, 3600e3); // a whole class may sign up from one studio network
  const name = text(body.name, 'Имя', 1, 40);
  const email = text(body.email, 'Почта', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { bad('Проверьте адрес почты.'); }
  const password = checkPassword(body.password);
  if (body.adult !== true) { bad('Сообщество открыто только для женщин старше 18 лет.'); }
  if (body.rules !== true) { bad('Чтобы продолжить, примите правила сообщества.'); }
  let invite = null;
  if (getSetting('inviteRequired', false)) {
    invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(String(body.invite || '').trim().toUpperCase());
    if (!invite || invite.used_by) { bad('Код приглашения не подошёл. Проверьте его или попросите новый.'); }
  }
  if (db.prepare('SELECT 1 FROM members WHERE email = ?').get(email)) { bad('Аккаунт с такой почтой уже есть. Попробуйте войти.', 409); }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPassword(password, salt);
  const info = db.prepare('INSERT INTO members(email, name, pass_hash, pass_salt, created_at) VALUES(?, ?, ?, ?, ?)').run(email, name, hash, salt, now());
  const id = Number(info.lastInsertRowid);
  if (invite) { db.prepare('UPDATE invites SET used_by = ? WHERE code = ?').run(id, invite.code); }
  return { token: newSession(id), member: { id, name, email, role: 'member' }, state: {} };
});

route('POST', /^\/api\/login$/, async ({ body, ip }) => {
  const email = String(body.email || '').trim().toLowerCase();
  limit('login:' + ip + ':' + email, 10, 600e3);
  limit('login:' + email, 30, 900e3); // also per account, in case the visitor address cannot be trusted
  const m = db.prepare('SELECT * FROM members WHERE email = ?').get(email);
  // Hash even when the account is unknown, so the answer takes the same time either way.
  const hash = await hashPassword(String(body.password || ''), m ? m.pass_salt : 'no-such-account');
  if (!m || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(m.pass_hash))) { bad('Почта или пароль не подошли.', 401); }
  if (!m.active) { bad('Этот аккаунт отключён. Напишите преподавателю.', 403); }
  return { token: newSession(m.id), member: publicMember(m), state: parseState(m.state) };
});

route('POST', /^\/api\/logout$/, ({ req }) => {
  const m = auth(req);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(m.token));
  return { ok: true };
});

route('GET', /^\/api\/me$/, ({ req }) => { const m = auth(req); return { member: publicMember(m), state: parseState(m.state) }; });

route('PUT', /^\/api\/me\/state$/, ({ req, body }) => {
  const m = auth(req);
  if (!body.state || typeof body.state !== 'object' || Array.isArray(body.state)) { bad('Неверные данные.'); }
  db.prepare('UPDATE members SET state = ? WHERE id = ?').run(JSON.stringify(body.state), m.id);
  return { ok: true };
});

route('POST', /^\/api\/me\/password$/, async ({ req, body, ip }) => {
  const m = auth(req);
  limit('pass:' + ip + ':' + m.id, 10, 600e3);
  const current = await hashPassword(String(body.current || ''), m.pass_salt);
  if (!crypto.timingSafeEqual(Buffer.from(current), Buffer.from(m.pass_hash))) { bad('Текущий пароль не подошёл.', 403); }
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE members SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(await hashPassword(checkPassword(body.next), salt), salt, m.id);
  // Sign out every other device.
  db.prepare('DELETE FROM sessions WHERE member_id = ? AND token_hash <> ?').run(m.id, sha(m.token));
  return { ok: true };
});

route('DELETE', /^\/api\/me$/, ({ req }) => {
  const m = auth(req);
  if (m.role === 'owner') { bad('Аккаунт преподавателя нельзя удалить из приложения.', 403); }
  db.prepare('DELETE FROM members WHERE id = ?').run(m.id); // sessions, messages and reports go with it
  return { ok: true };
});

route('GET', /^\/api\/content$/, () => getSetting('content', { updates: [], videos: {} }));

const messageRow = (r) => ({ id: r.id, topic: r.topic, memberId: r.member_id, name: r.name, teacher: r.role === 'owner', text: r.text, at: r.created_at });

route('GET', /^\/api\/topics\/([a-z0-9-]+)\/messages$/, ({ req, params, query }) => {
  auth(req);
  if (!TOPIC_IDS.has(params[0])) { bad('Нет такой темы.', 404); }
  const after = Number(query.get('after')) || 0;
  const rows = db.prepare(`SELECT * FROM (SELECT g.id, g.topic, g.member_id, g.text, g.created_at, m.name, m.role FROM messages g JOIN members m ON m.id = g.member_id
    WHERE g.topic = ? AND g.deleted = 0 AND g.id > ? ORDER BY g.id DESC LIMIT 200) ORDER BY id`).all(params[0], after);
  // The newest 500 ids and which of them are still present, so the app can drop messages that were removed.
  const recent = db.prepare('SELECT id, deleted FROM messages WHERE topic = ? ORDER BY id DESC LIMIT 500').all(params[0]);
  return { messages: rows.map(messageRow), alive: recent.filter((r) => !r.deleted).map((r) => r.id), aliveFrom: recent.length ? recent[recent.length - 1].id : 0 };
});

route('POST', /^\/api\/topics\/([a-z0-9-]+)\/messages$/, ({ req, params, body }) => {
  const m = auth(req);
  if (!TOPIC_IDS.has(params[0])) { bad('Нет такой темы.', 404); }
  limit('msg:' + m.id, 20, 60e3);
  const t = text(body.text, 'Сообщение', 1, 1000);
  const at = now();
  const info = db.prepare('INSERT INTO messages(topic, member_id, text, created_at) VALUES(?, ?, ?, ?)').run(params[0], m.id, t, at);
  return { message: { id: Number(info.lastInsertRowid), topic: params[0], memberId: m.id, name: m.name, teacher: m.role === 'owner', text: t, at } };
});

route('DELETE', /^\/api\/messages\/(\d+)$/, ({ req, params }) => {
  const m = auth(req);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(Number(params[0]));
  if (!msg) { bad('Сообщение не найдено.', 404); }
  if (msg.member_id !== m.id && m.role !== 'owner') { bad('Недостаточно прав.', 403); }
  db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(msg.id);
  db.prepare("UPDATE reports SET status = 'removed' WHERE message_id = ? AND status = 'open'").run(msg.id);
  return { ok: true };
});

route('POST', /^\/api\/messages\/(\d+)\/report$/, ({ req, params }) => {
  const m = auth(req);
  limit('report:' + m.id, 20, 3600e3);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(Number(params[0]));
  if (!msg) { bad('Сообщение не найдено.', 404); }
  if (msg.member_id === m.id) { bad('Нельзя пожаловаться на своё сообщение.'); }
  db.prepare('INSERT OR IGNORE INTO reports(message_id, reporter_id, created_at) VALUES(?, ?, ?)').run(msg.id, m.id, now());
  return { ok: true };
});

route('POST', /^\/api\/feedback$/, ({ req, body }) => {
  const m = auth(req);
  limit('fb:' + m.id, 10, 3600e3);
  db.prepare('INSERT INTO feedback(member_id, about, text, created_at) VALUES(?, ?, ?, ?)').run(m.id, text(body.about, 'Тема', 1, 60), text(body.text, 'Сообщение', 1, 2000), now());
  return { ok: true };
});

// ---------- owner ----------

route('POST', /^\/api\/owner\/claim$/, ({ req, body, ip }) => {
  const m = auth(req);
  limit('claim:' + ip, 5, 3600e3);
  const key = String(body.key || '');
  if (OWNER_KEY.length < 16) { bad('На сервере не задан ключ владельца (OWNER_KEY).', 503); }
  if (key.length !== OWNER_KEY.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(OWNER_KEY))) { bad('Ключ не подошёл.', 403); }
  db.prepare("UPDATE members SET role = 'owner' WHERE id = ?").run(m.id);
  return { ok: true };
});

route('GET', /^\/api\/owner\/overview$/, ({ req }) => {
  auth(req, 'owner');
  return {
    inviteRequired: !!getSetting('inviteRequired', false),
    members: db.prepare('SELECT id, name, email, role, active, created_at AS at FROM members ORDER BY id DESC').all(),
    invites: db.prepare('SELECT i.code, i.note, i.created_at AS at, m.name AS usedBy FROM invites i LEFT JOIN members m ON m.id = i.used_by ORDER BY i.created_at DESC, i.code').all(),
    reports: db.prepare(`SELECT g.id AS messageId, g.topic, g.text, a.name AS author, a.id AS authorId, COUNT(*) AS count, MIN(r.created_at) AS at
      FROM reports r JOIN messages g ON g.id = r.message_id JOIN members a ON a.id = g.member_id
      WHERE r.status = 'open' AND g.deleted = 0 GROUP BY g.id ORDER BY at`).all(),
    feedback: db.prepare('SELECT f.id, f.about, f.text, f.created_at AS at, m.name FROM feedback f LEFT JOIN members m ON m.id = f.member_id ORDER BY f.id DESC LIMIT 200').all(),
    content: getSetting('content', { updates: [], videos: {} }),
    classes: CONTENT.classes.map((c) => ({ id: c.id, title: c.title }))
  };
});

route('POST', /^\/api\/owner\/settings$/, ({ req, body }) => {
  auth(req, 'owner');
  setSetting('inviteRequired', body.inviteRequired === true);
  return { ok: true };
});

route('POST', /^\/api\/owner\/invites$/, ({ req, body }) => {
  auth(req, 'owner');
  const count = Math.min(Math.max(Number(body.count) || 1, 1), 50);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 80) : '';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', codes = [];
  for (let i = 0; i < count; i++) {
    let code = '';
    for (const b of crypto.randomBytes(10)) { code += alphabet[b % alphabet.length]; }
    db.prepare('INSERT INTO invites(code, note, created_at) VALUES(?, ?, ?)').run(code, note, now());
    codes.push(code);
  }
  return { codes };
});

route('POST', /^\/api\/owner\/reports\/(\d+)$/, ({ req, params, body }) => {
  auth(req, 'owner');
  const id = Number(params[0]);
  if (body.action === 'remove') { db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(id); }
  else if (body.action !== 'dismiss') { bad('Неизвестное действие.'); }
  db.prepare("UPDATE reports SET status = ? WHERE message_id = ? AND status = 'open'").run(body.action === 'remove' ? 'removed' : 'dismissed', id);
  return { ok: true };
});

route('POST', /^\/api\/owner\/members\/(\d+)$/, async ({ req, params, body }) => {
  const owner = auth(req, 'owner');
  const id = Number(params[0]);
  const m = db.prepare('SELECT * FROM members WHERE id = ?').get(id);
  if (!m) { bad('Участница не найдена.', 404); }
  if (m.id === owner.id) { bad('Это ваш собственный аккаунт.'); }
  if (typeof body.active === 'boolean') {
    db.prepare('UPDATE members SET active = ? WHERE id = ?').run(body.active ? 1 : 0, id);
    if (!body.active) { db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id); }
  }
  if (body.resetPassword === true) {
    const temp = crypto.randomBytes(9).toString('base64url'), salt = crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE members SET pass_hash = ?, pass_salt = ? WHERE id = ?').run(await hashPassword(temp, salt), salt, id);
    db.prepare('DELETE FROM sessions WHERE member_id = ?').run(id);
    return { ok: true, temporaryPassword: temp };
  }
  return { ok: true };
});

route('POST', /^\/api\/owner\/updates$/, ({ req, body }) => {
  auth(req, 'owner');
  const u = {};
  for (const [key, label, max] of [['dates', 'Даты', 60], ['title', 'Заголовок', 120], ['lead', 'Вступление', 1000], ['fresh', 'Новое', 1000], ['tryIt', 'Попробуйте', 1000], ['community', 'Из сообщества', 1000], ['question', 'Вопрос недели', 300]]) {
    u[key] = text(body[key], label, 1, max);
  }
  const content = getSetting('content', { updates: [], videos: {} });
  content.updates = [u].concat(content.updates).slice(0, 60);
  setSetting('content', content);
  return { ok: true };
});

route('POST', /^\/api\/owner\/videos$/, ({ req, body }) => {
  auth(req, 'owner');
  if (!CLASS_IDS.has(body.classId)) { bad('Нет такого занятия.', 404); }
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  const content = getSetting('content', { updates: [], videos: {} });
  if (!url) { delete content.videos[body.classId]; }
  else {
    let host = '';
    try { const p = new URL(url); if (p.protocol === 'https:') { host = p.hostname; } } catch (e) { /* not a url */ }
    const isFile = /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
    if (!host || url.length > 500 || (!isFile && !EMBED_HOSTS.includes(host))) { bad('Нужна https-ссылка на видеофайл или на плеер Rutube, VK Видео, YouTube или Vimeo.'); }
    content.videos[body.classId] = url;
  }
  setSetting('content', content);
  return { ok: true };
});

// ---------- http ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' https:; frame-src " + EMBED_HOSTS.map((h) => 'https://' + h).join(' ') + "; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) { rel += 'index.html'; }
  const file = path.normalize(path.join(ROOT, rel));
  const inside = file.startsWith(ROOT + path.sep);
  const hidden = rel.split('/').some((part) => part.startsWith('.')) || rel.startsWith('/server/') || rel.startsWith('/node_modules/');
  const type = TYPES[path.extname(file)];
  if (!inside || hidden || !type || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return;
  }
  const size = fs.statSync(file).size;
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP, 'Accept-Ranges': 'bytes' };
  // Phones ask for video in pieces; without ranges they cannot seek or, on iPhone, play at all.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2]) && size > 0) {
    let start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
    res.writeHead(206, Object.assign(headers, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Content-Length': end - start + 1 }));
    if (req.method === 'HEAD') { res.end(); } else { fs.createReadStream(file, { start, end }).pipe(res); }
    return;
  }
  res.writeHead(200, Object.assign(headers, { 'Content-Length': size }));
  if (req.method === 'HEAD') { res.end(); } else { fs.createReadStream(file).pipe(res); }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'Слишком большой запрос.')); req.destroy(); } else { chunks.push(c); } });
    req.on('end', () => {
      if (!chunks.length) { resolve({}); return; }
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
      catch (e) { reject(new HttpError(400, 'Неверный формат запроса.')); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  let url;
  try { url = new URL(req.url, 'http://localhost'); decodeURIComponent(url.pathname); }
  catch (e) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Bad request'); return; }
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    serveStatic(req, res, url.pathname); return;
  }
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    const found = routes.map((r) => ({ r, m: r.method === req.method && url.pathname.match(r.pattern) })).find((x) => x.m);
    if (!found) { bad('Не найдено.', 404); }
    const forwarded = TRUST_PROXY && req.headers['x-forwarded-for'];
    const ip = forwarded ? String(forwarded).split(',')[0].trim() : req.socket.remoteAddress;
    limit('all:' + ip, 1200, 60e3);
    const body = req.method === 'GET' ? {} : await readBody(req);
    send(200, await found.r.handler({ req, body, ip, params: found.m.slice(1), query: url.searchParams }));
  } catch (e) {
    if (e instanceof HttpError) { send(e.status, { error: e.message }); }
    else { console.error(e); send(500, { error: 'Что-то пошло не так. Попробуйте ещё раз.' }); }
  }
});

server.listen(PORT, () => {
  console.log('Listening on port ' + PORT + (OWNER_KEY.length < 16 ? ' (OWNER_KEY is not set: the owner panel cannot be claimed)' : ''));
});
