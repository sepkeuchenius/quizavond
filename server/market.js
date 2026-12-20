// QueGenius marketplace: quizzes that people upload and everyone can play.
//
// Storage: Postgres (DATABASE_URL, a CloudNativePG cluster in production). Without DATABASE_URL an
// in-memory store is used, so the dev server works without a database (uploads are lost on restart).
//
// Upload format (what /agents.md documents): { name, description?, author?, language?, questions: [ ... ] }
// Each question is an object with a "type"; see validate(). Stored as given (normalised) and converted
// to the TV's question-bank format ("parts", one per kind) when a TV fetches it.
'use strict';
const crypto = require('crypto');

const LIMITS = { minQuestions: 5, maxQuestions: 500, question: 220, answer: 80, name: 60, description: 300, author: 40 };
const TYPES = ['multiple', 'truefalse', 'estimate', 'order', 'picture', 'vote'];
// Part kind (TV bank type) per question type. The TV fetches one part per kind: /api/market/<slug>/<kind>.
const PART = { multiple: 'trivia', truefalse: 'tf', estimate: 'estimate', order: 'order', picture: 'picture', vote: 'vote' };

/* ---------- Validation ---------- */
const str = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '');
const level = (v) => ([1, 2, 3].includes(v) ? v : 2);

// Returns { quiz, errors }: quiz is the cleaned quiz when there are no errors.
function validate(input) {
  const errors = [];
  const err = (where, msg) => { if (errors.length < 30) errors.push(where ? `${where}: ${msg}` : msg); };
  if (Array.isArray(input)) input = { questions: input };
  if (!input || typeof input !== 'object') return { errors: ['Verwacht een JSON-object met "name" en "questions".'] };
  const name = str(input.name), description = str(input.description), author = str(input.author);
  const language = input.language === 'en' ? 'en' : 'nl';
  if (!name) err('name', 'verplicht');
  if (name.length > LIMITS.name) err('name', `maximaal ${LIMITS.name} tekens`);
  if (description.length > LIMITS.description) err('description', `maximaal ${LIMITS.description} tekens`);
  if (author.length > LIMITS.author) err('author', `maximaal ${LIMITS.author} tekens`);
  const qs = Array.isArray(input.questions) ? input.questions : null;
  if (!qs) return { errors: [...errors, 'questions: verplicht, een lijst met vragen'] };
  if (qs.length < LIMITS.minQuestions) err('questions', `minstens ${LIMITS.minQuestions} vragen`);
  if (qs.length > LIMITS.maxQuestions) err('questions', `maximaal ${LIMITS.maxQuestions} vragen`);

  const text = (where, v, max, label = 'tekst') => {
    const t = str(v);
    if (!t) err(where, `${label} ontbreekt`);
    else if (t.length > max) err(where, `${label} is langer dan ${max} tekens`);
    return t;
  };
  const answers = (where, q) => {
    const correct = text(`${where}.correct`, q.correct, LIMITS.answer, 'antwoord');
    const wrong = Array.isArray(q.wrong) ? q.wrong.map((w, i) => text(`${where}.wrong[${i}]`, w, LIMITS.answer, 'fout antwoord')) : [];
    if (wrong.length < 1 || wrong.length > 3) err(`${where}.wrong`, '1 tot 3 foute antwoorden');
    const all = [correct, ...wrong].map((a) => a.toLowerCase());
    if (new Set(all).size !== all.length) err(where, 'antwoorden moeten allemaal verschillend zijn');
    return { correct, wrong };
  };
  const seen = new Set();
  const out = qs.slice(0, LIMITS.maxQuestions).map((q, i) => {
    const where = `questions[${i}]`;
    if (!q || typeof q !== 'object') { err(where, 'moet een object zijn'); return null; }
    const type = TYPES.includes(q.type) ? q.type : null;
    if (!type) { err(`${where}.type`, `een van: ${TYPES.join(', ')}`); return null; }
    const lv = level(q.level);
    let c;
    switch (type) {
      case 'multiple':
        c = { type, level: lv, question: text(`${where}.question`, q.question, LIMITS.question, 'vraag'), ...answers(where, q) };
        break;
      case 'picture': {
        const image = str(q.image);
        if (!/^https:\/\/[^\s"'<>]+$/i.test(image) || image.length > 500) err(`${where}.image`, 'een https-link naar een afbeelding');
        c = { type, level: lv, image, question: str(q.question).slice(0, LIMITS.question) || 'Wat zie je hier?', ...answers(where, q) };
        break;
      }
      case 'truefalse':
        if (typeof q.answer !== 'boolean') err(`${where}.answer`, 'true of false');
        c = { type, level: lv, statement: text(`${where}.statement`, q.statement, LIMITS.question, 'stelling'), answer: q.answer === true };
        break;
      case 'estimate':
        if (typeof q.answer !== 'number' || !Number.isFinite(q.answer) || q.answer < 0 || q.answer > 1e12) err(`${where}.answer`, 'een getal (0 of meer)');
        c = { type, level: lv, question: text(`${where}.question`, q.question, LIMITS.question, 'vraag'), answer: +q.answer || 0, unit: str(q.unit).slice(0, 20) };
        break;
      case 'order': {
        const items = Array.isArray(q.items) ? q.items : [];
        if (items.length < 3 || items.length > 6) err(`${where}.items`, '3 tot 6 items, in de juiste volgorde');
        c = { type, level: lv, question: text(`${where}.question`, q.question, LIMITS.question, 'vraag'),
          items: items.slice(0, 6).map((it, j) => {
            const o = typeof it === 'string' ? { label: it } : it || {};
            return { label: text(`${where}.items[${j}].label`, o.label, LIMITS.answer, 'label'), detail: str(o.detail).slice(0, 40) };
          }) };
        break;
      }
      case 'vote':
        c = { type, level: 0, question: text(`${where}.question`, q.question, LIMITS.question, 'vraag') };
        break;
    }
    const key = (c.question || c.statement || '').toLowerCase();
    if (key && seen.has(key)) err(where, 'dubbele vraag');
    seen.add(key);
    return c;
  }).filter(Boolean);
  if (errors.length) return { errors };
  return { quiz: { name, description, author: author || 'Anoniem', language, questions: out }, errors: [] };
}

// TV question-bank part for one kind (same item layout as web/vragen/*.json).
function toPart(quiz, kind) {
  const qs = quiz.questions.filter((q) => PART[q.type] === kind);
  const items = qs.map((q) => {
    switch (q.type) {
      case 'multiple': return [q.level, q.question, q.correct, ...q.wrong];
      case 'picture': return [q.level, q.image, q.question, q.correct, ...q.wrong];
      case 'truefalse': return [q.level, q.statement, q.answer];
      case 'estimate': return [q.level, q.question, q.answer, q.unit];
      case 'order': return [q.level, q.question, q.items.map((it, i) => [it.label, i + 1, it.detail])];
      case 'vote': return [0, q.question];
    }
  });
  return { name: quiz.name, type: kind === 'trivia' ? undefined : kind, items };
}
const partsOf = (quiz) => [...new Set(quiz.questions.map((q) => PART[q.type]))];

/* ---------- Storage ---------- */
function slugify(name) {
  const base = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'quiz';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}
const summary = (r) => ({ slug: r.slug, name: r.name, description: r.description, author: r.author, language: r.language,
  count: r.count, parts: r.parts, plays: r.plays, created: r.created });

function memoryStore() {
  const rows = new Map();
  return {
    kind: 'memory',
    async ready() { return true; },
    async list() { return [...rows.values()].filter((r) => !r.hidden).sort((a, b) => b.created - a.created).map(summary); },
    async get(slug) { const r = rows.get(slug); return r && !r.hidden ? r : null; },
    async add(r) { rows.set(r.slug, { ...r, plays: 0, created: new Date(), hidden: false }); },
    async played(slug) { const r = rows.get(slug); if (r) r.plays++; },
    async remove(slug) { rows.delete(slug); },
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 4, idleTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('pg pool error', e.message));
  let ok = null;
  const ready = () => (ok = ok || pool.query(`
    CREATE TABLE IF NOT EXISTS quizzes (
      slug        text PRIMARY KEY,
      name        text NOT NULL,
      description text NOT NULL DEFAULT '',
      author      text NOT NULL DEFAULT '',
      language    text NOT NULL DEFAULT 'nl',
      quiz        jsonb NOT NULL,
      count       int NOT NULL,
      parts       text[] NOT NULL,
      edit_hash   text NOT NULL,
      plays       int NOT NULL DEFAULT 0,
      hidden      boolean NOT NULL DEFAULT false,
      created     timestamptz NOT NULL DEFAULT now()
    )`).then(() => true).catch((e) => { ok = null; throw e; })); // retried on the next request while the database starts
  const cols = 'slug, name, description, author, language, count, parts, plays, created';
  return {
    kind: 'postgres',
    ready,
    async list() { await ready(); return (await pool.query(`SELECT ${cols} FROM quizzes WHERE NOT hidden ORDER BY created DESC LIMIT 500`)).rows.map(summary); },
    async get(slug) { await ready(); const r = (await pool.query(`SELECT ${cols}, quiz, edit_hash FROM quizzes WHERE slug = $1 AND NOT hidden`, [slug])).rows[0]; return r || null; },
    async add(r) {
      await ready();
      await pool.query('INSERT INTO quizzes (slug, name, description, author, language, quiz, count, parts, edit_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [r.slug, r.name, r.description, r.author, r.language, JSON.stringify(r.quiz), r.count, r.parts, r.edit_hash]);
    },
    async played(slug) { await ready(); await pool.query('UPDATE quizzes SET plays = plays + 1 WHERE slug = $1', [slug]); },
    async remove(slug) { await ready(); await pool.query('DELETE FROM quizzes WHERE slug = $1', [slug]); },
  };
}

const store = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : memoryStore();
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/* ---------- HTTP ---------- */
const uploads = new Map(); // ip -> [timestamps]; at most 10 uploads per hour per address
function rateOk(ip) {
  const now = Date.now(), list = (uploads.get(ip) || []).filter((t) => now - t < 3600e3);
  if (list.length >= 10) return false;
  list.push(now); uploads.set(ip, list);
  if (uploads.size > 5000) uploads.clear();
  return true;
}
function readJson(req, max = 600 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

// Handles /api/market…; returns false when the path is not a marketplace route.
async function handle(req, res, p, sendJson) {
  if (!p.startsWith('/api/market')) return false;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (p === '/api/market' && req.method === 'GET') return sendJson(200, { store: store.kind, quizzes: await store.list() }), true;
    if ((p === '/api/market' || p === '/api/market/validate') && req.method === 'POST') {
      let body;
      try { body = await readJson(req); } catch (e) { return sendJson(400, { errors: [e.message === 'too big' ? 'Bestand is te groot (max 600 kB).' : 'Dit is geen geldige JSON.'] }), true; }
      const { quiz, errors } = validate(body);
      if (errors.length) return sendJson(422, { errors }), true;
      const kinds = {};
      quiz.questions.forEach((q) => (kinds[q.type] = (kinds[q.type] || 0) + 1));
      if (p === '/api/market/validate') return sendJson(200, { ok: true, name: quiz.name, count: quiz.questions.length, kinds }), true;
      if (!rateOk(ip)) return sendJson(429, { errors: ['Te veel uploads, probeer het over een uur opnieuw.'] }), true;
      const slug = slugify(quiz.name), editToken = crypto.randomBytes(16).toString('hex');
      await store.add({ slug, name: quiz.name, description: quiz.description, author: quiz.author, language: quiz.language, quiz,
        count: quiz.questions.length, parts: partsOf(quiz), edit_hash: hash(editToken) });
      console.log(new Date().toISOString(), 'market upload', slug, quiz.questions.length, 'questions');
      return sendJson(201, { ok: true, slug, editToken, count: quiz.questions.length, kinds }), true;
    }
    const m = p.match(/^\/api\/market\/([a-z0-9-]{3,60})(?:\/([a-z]+))?$/);
    if (!m) return sendJson(404, { errors: ['Niet gevonden'] }), true;
    const [, slug, kind] = m;
    if (req.method === 'DELETE' && !kind) {
      const r = await store.get(slug);
      const token = String(req.headers['x-edit-token'] || ''), admin = process.env.MARKET_ADMIN_TOKEN;
      if (!r) return sendJson(404, { errors: ['Niet gevonden'] }), true;
      if (!(token && (hash(token) === r.edit_hash || (admin && token === admin)))) return sendJson(403, { errors: ['Geen toegang'] }), true;
      await store.remove(slug);
      return sendJson(200, { ok: true }), true;
    }
    if (req.method !== 'GET') return sendJson(405, { errors: ['Niet toegestaan'] }), true;
    const r = await store.get(slug);
    if (!r) return sendJson(404, { errors: ['Niet gevonden'] }), true;
    if (!kind) { // the whole quiz, in upload format (to view or copy it)
      const { quiz } = r;
      return sendJson(200, { ...summary(r), quiz }), true;
    }
    if (!Object.values(PART).includes(kind)) return sendJson(404, { errors: ['Niet gevonden'] }), true;
    if (kind === r.parts[0]) store.played(slug).catch(() => {}); // count a play once per game (the TV fetches the first part first)
    return sendJson(200, toPart(r.quiz, kind)), true;
  } catch (e) {
    console.error(new Date().toISOString(), 'market error', p, e.message);
    return sendJson(503, { errors: ['De marktplaats is even niet bereikbaar. Probeer het straks opnieuw.'] }), true;
  }
}

module.exports = { handle, validate, toPart, store };
