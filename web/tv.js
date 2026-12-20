'use strict';
/* QueGenius – TV host. Runs in the Android TV app's WebView (or any browser via the dev server).
   The native side only relays WebSocket messages; all game logic lives here. */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SHAPES = [
  '<svg class="shape" viewBox="0 0 64 64"><path d="M32 6 60 56H4z" fill="#fff"/></svg>',
  '<svg class="shape" viewBox="0 0 64 64"><path d="M32 4 60 32 32 60 4 32z" fill="#fff"/></svg>',
  '<svg class="shape" viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="#fff"/></svg>',
  '<svg class="shape" viewBox="0 0 64 64"><rect x="7" y="7" width="50" height="50" rx="4" fill="#fff"/></svg>',
];
const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦉', '🐧', '🐯', '🦄', '🐨', '🐵', '🐳', '🦖', '🐝', '🦩', '🐢', '🐰', '🐶', '🐱', '🦔'];

const CATEGORIES = [
  [0, 'Alles door elkaar'], [9, 'Algemene kennis'], [17, 'Wetenschap & natuur'], [22, 'Aardrijkskunde'],
  [23, 'Geschiedenis'], [21, 'Sport'], [11, 'Film'], [12, 'Muziek'], [14, 'Televisie'], [15, 'Videogames'],
  [27, 'Dieren'], [18, 'Computers'], [10, 'Boeken'], [25, 'Kunst'], [20, 'Mythologie'], [19, 'Wiskunde'],
  [26, 'Beroemdheden'], [28, 'Voertuigen'], [16, 'Bordspellen'], [29, 'Strips'], [30, 'Gadgets'],
  [31, 'Anime & manga'], [32, 'Tekenfilms'], [13, 'Musicals & theater'], [24, 'Politiek'],
];
const CAT_NAME = Object.fromEntries(CATEGORIES.filter((c) => c[0]).map((c) => [c[0], c[1]]));
const DIFFS = [['', 'Gemengd'], ['easy', 'Makkelijk'], ['medium', 'Gemiddeld'], ['hard', 'Moeilijk']];
const DIFF_NL = { easy: 'Makkelijk', medium: 'Gemiddeld', hard: 'Moeilijk' };
const COUNTS = [5, 10, 15, 20, 30];
const MUSIC = [['Rustig', 0.45], ['Alleen tussendoor', 0.45], ['Zacht', 0.2], ['Uit', 0]]; // 'Alleen tussendoor': silent during questions
const SOURCES = ['Nederlands', 'Engels (Open Trivia DB)', 'Marktplaats'];
const MODES = ['Klassiek', 'Buzzer', 'Gemengd', 'Afvaller', 'Geen haast'];
const JOKERS = ['Uit', '1 per speler', '2 per speler', '3 per speler'];
const DOUBLE_PENALTY = 500; // a wrong answer with a joker costs this much
// Icon and one-line explanation per option, shown in the option picker (OK on a lobby row).
const OPT_INFO = {
  mode: [['🏁', 'Iedereen antwoordt tegelijk. Hoe sneller, hoe meer punten.'], ['🔔', 'Wie het eerst drukt mag antwoorden. Fout = −500 en de rest krijgt een kans.'],
    ['🔀', 'Meestal antwoordt iedereen tegelijk, soms is het een buzzervraag. Hoe vaak stel je in bij Buzzervragen.'], ['💀', 'Fout of te laat? Dan lig je eruit. Wie blijft als laatste over?'],
    ['🐢', 'Goed = 1000 punten, hoe snel je bent maakt niet uit. Lekker rustig.']],
  src: [['🇳🇱', 'Onze eigen vragen, met foto’s, muziek en spelletjes.'], ['🇬🇧', 'Duizenden Engelse vragen uit de Open Trivia DB.'],
    ['🛒', 'Quizzen die anderen hebben gemaakt. Zelf een quiz maken? Ga naar /maken op je telefoon of computer.']],
  diff: [['🎯', 'Van makkelijk naar moeilijk.'], ['🟢', 'Voor iedereen te doen.'], ['🟡', 'Even nadenken.'], ['🔴', 'Voor de echte kenners.']],
  count: COUNTS.map((n) => ['🔢', `Ongeveer ${Math.max(2, Math.round(n * 0.6))} minuten.`]),
  time: [['⚡', 'Snel, snel!'], ['⏱️', 'Vlot tempo.'], ['🙂', 'Genoeg tijd om na te denken.'], ['🐌', 'Alle tijd, ook voor lange vragen.']],
  teams: [['👤', 'Ieder voor zich.'], ['🔴🔵', 'Twee teams tegen elkaar.'], ['🔴🔵🟡', 'Drie teams.'], ['🔴🔵🟡🟢', 'Vier teams.']],
  teampick: [['🎲', 'De tv verdeelt iedereen eerlijk bij de start.'], ['📱', 'Iedereen kiest in de wachtkamer zelf een team op de telefoon.']],
  teamscore: [['⚖️', 'Gemiddelde per speler: eerlijk als de teams niet even groot zijn.'], ['➕', 'Alle punten opgeteld: een groter team heeft een voordeel.']],
  final: [['✋', 'Gewoon een laatste vraag.'], ['💰', 'Voor de laatste vraag zet iedereen tot 30% van z’n punten in. Goed = erbij, fout = eraf. Spannend, maar de stand draait niet helemaal om.']],
  jokers: [['✋', 'Geen jokers.'], ['🃏', 'Eén keer per spel zet je op je telefoon een joker in vóór je antwoordt: goed = dubbele punten, fout = −500.'],
    ['🃏🃏', 'Twee jokers per speler: goed = dubbele punten, fout = −500.'], ['🃏🃏🃏', 'Drie jokers per speler: goed = dubbele punten, fout = −500.']],
  buzztime: [['⚡', '3 seconden om te antwoorden na het drukken: alleen wie het echt weet, drukt.'], ['⏱️', '4 seconden om te antwoorden na het drukken.'],
    ['🕐', '5 seconden om te antwoorden na het drukken.'], ['🐢', '7 seconden: ruim de tijd na het drukken.']],
  buzzmix: [['🔔', 'Ongeveer 1 op de 10 vragen is een buzzervraag.'], ['🔔', 'Ongeveer 1 op de 4 vragen is een buzzervraag.'],
    ['🔔🔔', 'Ongeveer 1 op de 3 vragen is een buzzervraag.'], ['🔔🔔🔔', 'De helft van de vragen is een buzzervraag.']],
  music: [['🎹', 'Rustige achtergrondmuziek, ook tijdens de vragen.'], ['🤫', 'Muziek in de wachtkamer en bij de stand, stil tijdens de vragen.'], ['🔉', 'Rustig en extra zacht.'], ['🔇', 'Geen muziek, alleen geluidjes.']],
};
const BUZZ_TIMES = [3, 4, 5, 7]; // seconds the buzzing player gets to pick an answer (setting 'buzztime')
const BUZZ_MIX = [10, 25, 33, 50]; // Gemengd: share of multiple-choice questions that are buzzer questions (setting 'buzzmix')
const buzzMs = () => (BUZZ_TIMES[S.settings.buzztime] || 4) * 1000;
const BUZZ_PENALTY = 500;     // points lost for a wrong (or no) answer after buzzing
// Dutch question bank: web/vragen/<slug>.json, written for QueGenius.
const NL_CATS = [
  ['', 'Alles door elkaar'], ['nederland', 'Nederland'], ['geschiedenis', 'Geschiedenis'], ['aardrijkskunde', 'Aardrijkskunde'],
  ['sport', 'Sport'], ['muziek', 'Muziek'], ['filmtv', 'Film & tv'], ['wetenschap', 'Wetenschap'], ['natuur', 'Dieren & natuur'],
  ['eten', 'Eten & drinken'], ['taal', 'Taal & boeken'],
  ['@media', 'Beeld & geluid (mix)'], ['nummers-nl', 'Raad het nummer: NL'], ['nummers-hits', 'Raad het nummer: hits'],
  ['albums', 'Raad de albumhoes'], ['logos', 'Raad het logo'], ['vlaggen', 'Raad het land'],
  ['vogels', 'Vogels herkennen'], ['birds', 'Birds (English names)'],
  ['vogels-lijken', 'Vogels: lijken op elkaar'], ['birds-alike', 'Birds: look-alikes (English)'],
  ['schatten', 'Schatten'], ['volgorde', 'Op volgorde'], ['waarniet', 'Waar of niet waar (snel)'], ['wie', 'Wie van ons…?'],
  ['zoogdieren', 'Dieren: zoogdieren'], ['insecten', 'Dieren: insecten & spinnen'], ['zeedieren', 'Dieren: zee & vissen'],
  ['reptielen', 'Dieren: reptielen & amfibieën'], ['@dieren', 'Dieren (mix, met vogels)'],
  ['@feest', 'Feestmix (alle soorten)'], ['@muziek', 'Muziekavond (mix)'], ['@kennis', 'Algemene kennis (mix)'],
  ['@herkennen', 'Herkennen: plaatjes (mix)'], ['@spel', 'Spelletjes (mix)'],
];
// Category picker: sections of the full-screen grid, and an icon per category.
// The first section holds ready-made mixes (one press picks it); in the others you tick as many categories as you like.
const NL_GROUPS = [
  ['Kant-en-klare mixen', ['', '@feest', '@kennis', '@muziek', '@media', '@herkennen', '@dieren', '@spel']],
  ['Algemeen', ['nederland', 'geschiedenis', 'aardrijkskunde', 'sport', 'muziek', 'filmtv', 'wetenschap', 'natuur', 'eten', 'taal']],
  ['Beeld & geluid', ['nummers-nl', 'nummers-hits', 'albums', 'logos', 'vlaggen']],
  ['Dieren', ['zoogdieren', 'insecten', 'zeedieren', 'reptielen', 'vogels', 'vogels-lijken', 'birds', 'birds-alike']],
  ['Andere spelletjes', ['schatten', 'volgorde', 'waarniet', 'wie']],
];
const CAT_ICON = {
  '': '🎲', nederland: '🇳🇱', geschiedenis: '🏰', aardrijkskunde: '🌍', sport: '⚽', muziek: '🎸', filmtv: '🎬', wetenschap: '🔬',
  natuur: '🌳', eten: '🍕', taal: '📚', '@media': '🎞️', 'nummers-nl': '🎤', 'nummers-hits': '🎧', albums: '💿', logos: '🏷️', vlaggen: '🚩',
  '@dieren': '🐾', zoogdieren: '🦁', insecten: '🦋', zeedieren: '🐠', reptielen: '🦎', vogels: '🐦', 'vogels-lijken': '🔍', birds: '🇬🇧',
  'birds-alike': '🔎', '@feest': '🎉', '@muziek': '🎶', '@kennis': '🧠', '@herkennen': '👀', '@spel': '🃏', schatten: '🤔', volgorde: '🔢', waarniet: '⚡', wie: '👉',
};
// Shorter tile labels where the list name needs context the section heading already gives.
const TILE_NAME = { zoogdieren: 'Zoogdieren', insecten: 'Insecten & spinnen', zeedieren: 'Zee & vissen', reptielen: 'Reptielen & amfibieën',
  '@dieren': 'Alle dieren', '@media': 'Beeld & geluid', '@feest': 'Feestmix', '@muziek': 'Muziekavond', '@kennis': 'Algemene kennis',
  '@herkennen': 'Plaatjes herkennen', '@spel': 'Spelletjes', '': 'Alles door elkaar', 'nummers-nl': 'Nederlandse nummers', 'nummers-hits': 'Hits',
  albums: 'Albumhoezen', logos: "Logo's", vlaggen: 'Vlaggen', vogels: 'Vogels', 'vogels-lijken': 'Vogels die op elkaar lijken',
  birds: 'Birds (English)', 'birds-alike': 'Look-alike birds (EN)', waarniet: 'Waar of niet waar' };
const MEDIA_SLUGS = ['nummers-nl', 'nummers-hits', 'albums', 'logos', 'vlaggen', 'vogels'];
const BANK_FILE = { birds: 'vogels', 'vogels-lijken': 'vogels', 'birds-alike': 'vogels' }; // same photos, other names/options
const ALIKE = { 'vogels-lijken': 1, 'birds-alike': 1 }; // wrong answers come from the same bird group
const DIEREN_SLUGS = ['zoogdieren', 'insecten', 'zeedieren', 'reptielen', 'vogels'];
const MIXES = {
  '@media': MEDIA_SLUGS, '@dieren': DIEREN_SLUGS,
  '@muziek': ['muziek', 'nummers-nl', 'nummers-hits', 'albums'],
  '@kennis': ['nederland', 'geschiedenis', 'aardrijkskunde', 'sport', 'muziek', 'filmtv', 'wetenschap', 'natuur', 'eten', 'taal'],
  '@herkennen': ['logos', 'vlaggen', 'albums', 'vogels', 'zoogdieren', 'zeedieren', 'insecten'],
  '@spel': ['schatten', 'volgorde', 'waarniet', 'wie'],
};
const FEEST_SLUGS = MIXES['@feest'] = ['wie', 'schatten', 'volgorde', 'waarniet', 'nummers-hits', 'logos', 'vlaggen', 'nederland', 'filmtv', 'eten'];
const TEAMS = [['Rood', '#c4394a', '🔴'], ['Blauw', '#2b6f9e', '🔵'], ['Geel', '#cf9a1f', '🟡'], ['Groen', '#2a9461', '🟢']];
const TEAM_OPTS = ['Uit', '2 teams', '3 teams', '4 teams'];
const TEAM_PICK = ['Willekeurig', 'Zelf kiezen'];
const TEAM_SCORE = ['Gemiddelde', 'Opgeteld'];
const WAGER_MS = 15000;
const WAGER_PCTS = [0, 10, 20, 30]; // final question stakes: kept small so the ranking doesn't flip
const TIMES = [10, 15, 20, 30];
const INTRO_MS = 3500;

const S = {
  phase: 'lobby', // lobby | loading | error | intro | question | reveal | scores | final
  players: new Map(), // token -> player
  conns: new Map(), // connId -> token
  settings: load('qa_settings', { mpick: [], mode: 0, src: 0, ncat: 0, cat: 0, diff: 0, count: 1, time: 2, teams: 0, teampick: 0, teamscore: 0, final: 0, jokers: 0, music: 0, buzztime: 1, buzzmix: 1 }),
  focus: 10,
  questions: [],
  qi: -1,
  qStart: 0,
  limitMs: 20000,
  answers: new Map(), // token -> { choice, ms }
  tick: null,
  advanceTimer: null,
  joinUrl: '',
  room: '',
  publicUrl: null,
  otdbToken: localStorage.getItem('qa_otdb_token') || '',
  backArmed: false,
};

function load(k, d) { try { return Object.assign({}, d, JSON.parse(localStorage.getItem(k) || '{}')); } catch { return d; } }
function saveSettings() {
  try { localStorage.setItem('qa_settings', JSON.stringify(S.settings)); } catch {}
  if (S.phase === 'lobby') { sendAll(lobbyPayload); if ($('#players')) renderPlayers(); } // team options may have changed
}

/* ---------- Stage scaling (design at 1920×1080) ---------- */
// Measure <html> (100% × 100%) rather than innerWidth/innerHeight: Android TV's WebView can report
// innerWidth in device pixels during startup and then never fire 'resize', leaving the stage at 2× size.
function fit() {
  const root = document.documentElement;
  const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
  if (!w || !h) return;
  const s = Math.min(w / 1920, h / 1080);
  const st = $('#stage');
  st.style.transform = `scale(${s})`;
  st.style.left = (w - 1920 * s) / 2 + 'px';
  st.style.top = (h - 1080 * s) / 2 + 'px';
}
addEventListener('resize', fit);
addEventListener('load', fit);
if (window.ResizeObserver) new ResizeObserver(fit).observe(document.documentElement);

function show(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('on', el.id === id));
}
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600);
}

/* ---------- Sound (tiny synth, no assets) ---------- */
function beep(freq, dur = 0.12, type = 'sine', vol = 0.15, when = 0) {
  try {
    const actx = getAudio();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    const t0 = actx.currentTime + when;
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  } catch {}
}
const sfx = {
  buzz: () => { beep(220, 0.25, 'square', 0.18); beep(330, 0.3, 'square', 0.14, 0.08); },
  wrong: () => { beep(200, 0.18, 'sawtooth', 0.12); beep(140, 0.35, 'sawtooth', 0.12, 0.15); },
  join: () => { beep(660, 0.08); beep(990, 0.12, 'sine', 0.12, 0.08); },
  tick: () => beep(1200, 0.05, 'square', 0.05),
  go: () => { beep(523, 0.1); beep(784, 0.18, 'sine', 0.15, 0.1); },
  reveal: () => { [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.18, 'triangle', 0.14, i * 0.09)); },
  chat: () => { beep(880, 0.05, 'sine', 0.05); beep(1320, 0.07, 'sine', 0.04, 0.05); },
  win: () => { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => beep(f, 0.25, 'triangle', 0.15, i * 0.14)); },
};

/* ---------- Connection to the in-app relay ---------- */
let ws;
function connect() {
  // Reuse the same room code across reloads/app restarts so phones stay connected.
  const saved = load('qa_room', {});
  const q = saved.code && saved.key ? `&room=${saved.code}&key=${saved.key}` : '';
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=tv${q}`);
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'msg') onPlayerMsg(m.id, m.d || {});
    else if (m.t === 'close') onPlayerClose(m.id);
    else if (m.t === 'room') onRoom(m);
    else if (m.t === 'full') { $('#joinUrl').textContent = 'Server is vol, probeer het later opnieuw'; }
  };
  ws.onclose = () => { setTimeout(connect, 1500); };
}
function onRoom(m) {
  if (S.room && S.room !== m.code) {
    // Got a fresh room (old one expired): everyone has to rejoin with the new code.
    S.players.clear(); S.conns.clear();
    if (S.phase !== 'lobby') toLobby();
  }
  // A fresh connection means fresh connection ids: phones get 'tvreset' and rejoin, so forget the old ids.
  S.conns.clear();
  S.players.forEach((p) => (p.conn = null));
  S.room = m.code;
  try { localStorage.setItem('qa_room', JSON.stringify({ code: m.code, key: m.key })); } catch {}
  renderJoinInfo();
  if (S.phase === 'lobby') renderPlayers();
}
setInterval(() => { if (ws && ws.readyState === 1) ws.send('{"t":"ping"}'); }, 10000);

function sendTo(p, d) {
  if (p.conn != null && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'send', id: p.conn, d }));
}
function sendAll(fn) { S.players.forEach((p) => sendTo(p, typeof fn === 'function' ? fn(p) : fn)); }

function onPlayerMsg(conn, d) {
  if (d.type === 'join') return onJoin(conn, d);
  if (S.paused && d.type !== 'chat') return; // no answering while the game is paused
  const p = S.players.get(S.conns.get(conn));
  if (!p) return;
  if (d.type === 'answer') { if (S.buzzQ) onBuzzAnswer(p, d); else onAnswer(p, d); }
  else if (d.type === 'wager') onWager(p, d);
  else if (d.type === 'buzz') onBuzz(p, d);
  else if (d.type === 'double') onDouble(p, d);
  else if (d.type === 'team-pick') onTeamPick(p, d);
  else if (d.type === 'chat') onChat(p, d);
}

/* ---------- Chat: messages pop up from the bottom and drift away ---------- */
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\s])+$/u;
function onChat(p, d) {
  const now = Date.now();
  p.chatT = (p.chatT || []).filter((t) => now - t < 10000);
  if (p.chatT.length >= 5) return; // max 5 messages per 10 s per player
  const text = String(d.text || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) return;
  p.chatT.push(now);
  floatMsg(p, text);
}
function floatMsg(p, text) {
  const layer = $('#chat');
  while (layer.children.length >= 14) layer.firstChild.remove();
  const emo = EMOJI_ONLY.test(text) && [...text].length <= 8;
  const el = document.createElement('div');
  el.className = 'bubble' + (emo ? ' emo' : '');
  if (emo) el.textContent = text;
  else {
    el.innerHTML = '<span class="av"></span><span class="body"><b></b><span class="txt"></span></span>';
    el.querySelector('.av').textContent = p.avatar;
    el.querySelector('b').textContent = p.name;
    el.querySelector('.txt').textContent = text;
  }
  el.style.left = (emo ? 4 + Math.random() * 86 : 3 + Math.random() * 58) + '%';
  el.style.setProperty('--sway', (Math.random() * 160 - 80).toFixed(0) + 'px');
  el.style.setProperty('--tilt', (Math.random() * 8 - 4).toFixed(1) + 'deg');
  el.style.setProperty('--dur', (emo ? 4.5 + Math.random() : 6.5 + Math.random()).toFixed(2) + 's');
  el.addEventListener('animationend', () => el.remove());
  layer.appendChild(el);
  sfx.chat();
}

function onJoin(conn, d) {
  const token = String(d.token || '').slice(0, 64);
  let name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (!token || !name) return;
  let p = S.players.get(token);
  if (p) {
    if (p.conn != null && p.conn !== conn) S.conns.delete(p.conn);
  } else {
    if (S.players.size >= 40) return; // room is full
    const taken = new Set([...S.players.values()].map((x) => x.name.toLowerCase()));
    let n = name, i = 2;
    while (taken.has(n.toLowerCase())) n = `${name.slice(0, 13)} ${i++}`;
    const used = new Set([...S.players.values()].map((x) => x.avatar));
    const avatar = AVATARS.find((a) => !used.has(a)) || AVATARS[S.players.size % AVATARS.length];
    p = { token, name: n, avatar, score: 0, streak: 0, last: null, conn: null };
    S.players.set(token, p);
    sfx.join();
  }
  p.conn = conn;
  S.conns.set(conn, token);
  if (S.phase !== 'lobby') joinSmallestTeam(p);
  sendTo(p, { type: 'joined', name: p.name, avatar: p.avatar });
  syncPlayer(p);
  if (S.phase === 'lobby') renderPlayers();
}

function onPlayerClose(conn) {
  const token = S.conns.get(conn);
  S.conns.delete(conn);
  const p = S.players.get(token);
  if (!p || p.conn !== conn) return;
  p.conn = null;
  if (S.phase === 'lobby') {
    // Drop players who leave the lobby; they can rejoin any time.
    S.players.delete(token);
    renderPlayers();
  }
  // During a question a dropped phone simply times out; it can rejoin and still answer.
}

/* What a (re)connecting phone should see right now. */
function syncPlayer(p) {
  if (teamOf(p)) sendTo(p, { type: 'team', team: teamOf(p) });
  switch (S.phase) {
    case 'lobby': case 'loading': case 'error': return sendTo(p, lobbyPayload(p));
    case 'intro': sendTo(p, { type: 'get-ready', idx: S.qi + 1, total: S.questions.length }); break;
    case 'question':
      if (S.buzzQ) sendTo(p, S.buzz.current === p ? yourTurnPayload() : buzzerPayload(p));
      else if (p.out) sendTo(p, outPayload());
      else if (S.answers.has(p.token)) sendTo(p, lockedPayload(p));
      else sendTo(p, questionPayload(p));
      break;
    case 'wager':
      if (S.wagers.has(p.token)) sendTo(p, { type: 'locked', wager: S.wagers.get(p.token) });
      else sendTo(p, wagerPayload(p));
      break;
    case 'reveal': case 'scores': sendTo(p, resultPayload(p)); break;
    case 'final': return sendTo(p, finalPayload(p));
  }
  if (S.paused) sendTo(p, { type: 'paused' });
}

/* ---------- Lobby ---------- */
// [key, label, options] — the lobby rows, in order. The start button comes after the last one.
function settingDefs() {
  const nl = S.settings.src === 0;
  return [
    ['mode', 'Spelvorm', MODES],
    ...(S.settings.mode === 2 ? [['buzzmix', '↳ Buzzervragen', BUZZ_MIX.map((n) => n + '%')]] : []),
    ...(S.settings.mode === 1 || S.settings.mode === 2 ? [['buzztime', '↳ Antwoordtijd na drukken', BUZZ_TIMES.map((n) => n + ' sec')]] : []),
    ['src', 'Vragen', SOURCES],
    S.settings.src === 2 ? ['market', 'Quiz', (S.market || []).map((q) => q.name)]
      : [nl ? 'ncat' : 'cat', 'Categorie', (nl ? NL_CATS : CATEGORIES).map((c) => c[1])],
    ['diff', 'Moeilijkheid', DIFFS.map((d) => d[1])],
    ['count', 'Aantal vragen', COUNTS.map(String)],
    ['time', 'Tijd per vraag', TIMES.map((t) => t + ' sec')],
    ['teams', 'Teams', TEAM_OPTS],
    ...(S.settings.teams ? [['teampick', '↳ Teamindeling', TEAM_PICK], ['teamscore', '↳ Teamscore', TEAM_SCORE]] : []),
    ['final', '💰 Slotvraag met inzet', ['Uit', 'Aan']],
    ['jokers', '🃏 Jokers (×2 punten)', JOKERS],
    ['music', 'Muziek', MUSIC.map((m) => m[0])],
  ];
}
let START = 10; // index of the start button = number of setting rows (more when team options show)
function renderSettings() {
  const st = S.settings;
  const wasStart = S.focus === START;
  START = settingDefs().length;
  if (wasStart || S.focus > START) S.focus = START;
  const rows = settingDefs().map(([key, label, opts], i) =>
    `<div class="row ${S.focus === i ? 'focus' : ''}" data-i="${i}"><span class="lbl">${label}</span><span class="val">${key === 'ncat' || key === 'cat' || key === 'market' ? catLabel() : esc(opts[st[key]] ?? opts[0])}<span class="okhint">OK</span></span></div>`).join('');
  const ready = connectedPlayers().length > 0, half = Math.ceil(START / 2);
  // Two columns of compact cards, filled top-to-bottom: ▲▼ walks down the left column, then the right.
  $('#settings').style.gridTemplateRows = `repeat(${half}, auto) auto`;
  $('#settings').classList.toggle('many', START > 12); // lots of options: label and value on one line
  $('#settings').innerHTML = rows +
    `<div class="row start ${ready ? '' : 'disabled'} ${S.focus === START ? 'focus' : ''}" data-i="${START}" style="grid-row:${half + 1};grid-column:1 / -1">${ready ? 'Start de quiz ▶' : 'Wachten op spelers…'}</div>`;
}
function renderPlayers() {
  const list = [...S.players.values()];
  $('#playerCount').textContent = list.length ? `${list.length} ${list.length === 1 ? 'speler' : 'spelers'}` : '';
  const chip = (p) => `<div class="chip ${p.conn == null ? 'off' : ''}" ${lobbyTeam(p) != null ? `style="--tc:${TEAMS[lobbyTeam(p)][1]}"` : ''}><span class="av">${p.avatar}</span>${esc(p.name)}</div>`;
  const n = lobbyTeamCount();
  const el = $('#players');
  if (!list.length) el.innerHTML = '<div class="empty">Nog niemand… scan de QR-code met je telefoon.</div>';
  else if (n && S.settings.teampick === 1) {
    // Picking your own team: one column per team, plus who hasn't chosen yet.
    const cols = TEAMS.slice(0, n).map(([name, color, icon], t) => [`${icon} ${name}`, list.filter((p) => lobbyTeam(p) === t)]);
    const none = list.filter((p) => lobbyTeam(p) == null);
    if (none.length) cols.push(['Nog kiezen…', none]);
    el.innerHTML = cols.map(([title, ps]) => `<div class="tcol"><div class="tcol-h">${title} <small>${ps.length}</small></div>${ps.map(chip).join('')}</div>`).join('');
  } else el.innerHTML = list.map(chip).join('');
  el.classList.toggle('bycol', !!(n && S.settings.teampick === 1 && list.length));
  fitPlayers();
  renderSettings();
}
// Make every chip fit: step down through denser sizes until nothing overflows.
function fitPlayers() {
  const el = $('#players');
  for (let d = 0; d <= 4; d++) {
    el.dataset.dense = d;
    if (el.scrollHeight <= el.clientHeight + 2) return;
  }
}
const lobbyTeamCount = () => [0, 2, 3, 4][S.settings.teams] || 0;
function lobbyTeam(p) { return lobbyTeamCount() && S.settings.teampick === 1 && p.teamPick != null && p.teamPick < lobbyTeamCount() ? p.teamPick : null; }
function lobbyPayload(p) {
  const n = lobbyTeamCount();
  return { type: 'lobby', teamPick: n && S.settings.teampick === 1 ? TEAMS.slice(0, n).map(([name, color, icon]) => ({ name, color, icon })) : null, myTeam: lobbyTeam(p) };
}
function onTeamPick(p, d) {
  const t = d.team | 0;
  if (S.phase !== 'lobby' || !lobbyTeamCount() || S.settings.teampick !== 1 || t < 0 || t >= lobbyTeamCount()) return;
  p.teamPick = t;
  sendTo(p, lobbyPayload(p));
  renderPlayers();
}
function connectedPlayers() { return [...S.players.values()].filter((p) => p.conn != null); }

function renderJoinInfo() {
  if (!S.room) { $('#joinUrl').textContent = 'Verbinden…'; $('#roomCode').textContent = '····'; return; }
  const base = (S.publicUrl || location.origin).replace(/\/+$/, '');
  const url = `${base}/${S.room}`;
  $('#roomCode').textContent = S.room;
  if (url === S.joinUrl) return;
  S.joinUrl = url;
  const qr = qrcode(0, 'M');
  qr.addData(url); qr.make();
  $('#qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
  $('#joinUrl').textContent = base.replace(/^https?:\/\//, '');
}

function toLobby() {
  closePicker(false);
  unpauseQuietly();
  clearTimers();
  stopClip();
  S.phase = 'lobby';
  S.questions = []; S.qi = -1;
  for (const [token, p] of S.players) {
    if (p.conn == null) S.players.delete(token);
    else { p.score = 0; p.streak = 0; p.last = null; p.team = null; }
  }
  S.teamCount = 0;
  sendAll({ type: 'team', team: null });
  show('lobby');
  Music.play('lobby');
  renderPlayers();
  renderJoinInfo();
  sendAll({ type: 'lobby' });
}

/* ---------- Category picker (OK on the Categorie row) ---------- */
// Your own selection (2+ categories), or null when a single category or a ready-made mix is chosen.
function ownPick() {
  const p = S.settings.pick;
  if (S.settings.src !== 0 || !Array.isArray(p)) return null;
  const ok = p.filter((x) => NL_CATS.some((c) => c[0] === x && x && x[0] !== '@'));
  return ok.length > 1 ? ok : null;
}
const catIdx = (slug) => NL_CATS.findIndex((c) => c[0] === slug);
const tileName = (slug) => TILE_NAME[slug] || (NL_CATS[catIdx(slug)] || [, slug])[1];
// Marketplace quizzes (summaries), fetched when the source is Marktplaats.
async function loadMarket() {
  try {
    const j = await (await fetch('/api/market', { cache: 'no-store' })).json();
    if (!j.quizzes) throw new Error('unavailable');
    S.market = j.quizzes; S.marketDown = false;
  } catch { S.market = S.market || []; S.marketDown = true; }
  const keep = new Set(S.market.map((q) => q.slug));
  S.settings.mpick = (S.settings.mpick || []).filter((x) => keep.has(x));
  if (S.phase === 'lobby') renderSettings();
  return S.market;
}
function catGroups() {
  if (S.settings.src === 2) return [['Marktplaats — vink één of meer quizzen aan', (S.market || []).map((q) =>
    ({ k: q.slug, name: q.name, icon: '🛒', sub: `${q.count} vragen · ${q.author}`, mix: false }))]];
  if (S.settings.src !== 0) return [['Open Trivia DB (Engels)', CATEGORIES.map((c, i) => ({ k: String(i), name: c[1], icon: i ? '❓' : '🎲', mix: true }))]];
  return NL_GROUPS.map(([title, slugs], g) => [title, slugs.filter((x) => catIdx(x) >= 0)
    .map((slug) => ({ k: slug, name: tileName(slug), icon: CAT_ICON[slug] || '❓', mix: g === 0 }))]);
}
async function openPicker() {
  if (S.settings.src === 2) await loadMarket();
  const mk = S.settings.src === 2, nl = S.settings.src === 0 || mk; // nl: multi-select with a Klaar button
  const cur = mk ? '' : nl ? (NL_CATS[S.settings.ncat] || NL_CATS[0])[0] : String(S.settings.cat || 0);
  const own = mk ? (S.settings.mpick || []).slice() : ownPick();
  // Ticked: your own selection, or the single category that is chosen now. A chosen mix starts with nothing ticked.
  const sel = new Set(own && own.length ? own : (nl && cur && cur[0] !== '@' ? [cur] : []));
  S.picker = { sel, focus: own && own.length ? own[0] : mk ? ((S.market || [])[0] || {}).slug || '@done' : cur };
  const groups = catGroups();
  $('#picker').innerHTML = `<div class="pk-title">${mk ? 'Kies een quiz van de marktplaats' : 'Kies een categorie'}${nl ? '<span> — of vink er meerdere aan om ze te mixen</span>' : ''}</div>` +
    groups.map(([title, tiles]) =>
      `<div class="pk-group"><div class="pk-head">${esc(title)}</div><div class="pk-grid ${mk ? 'market' : ''}">${tiles.map((t) =>
        `<div class="pk-tile ${t.mix ? 'mix' : 'tick'}" data-k="${esc(t.k)}"><span class="pk-ic">${t.icon}</span><span class="pk-nm">${esc(t.name)}${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</span>${t.mix ? '' : '<span class="pk-ck"></span>'}</div>`).join('')
        || (mk ? (S.marketDown ? `<div class="pk-empty">De marktplaats is even niet bereikbaar. Probeer het zo nog eens.</div>`
          : `<div class="pk-empty">Nog geen quizzen op de marktplaats. Maak er een op <b>${esc(location.host)}/maken</b></div>`) : '')}</div></div>`).join('') +
    (mk ? `<div class="pk-make">Zelf een quiz maken (met hulp van AI)? Ga op je telefoon of computer naar <b>${esc(location.host)}/maken</b></div>` : '') +
    (nl ? `<div class="pk-done pk-tile" data-k="@done"><span id="pkSel"></span><b>Klaar ✓</b></div>` : '') +
    `<div class="pk-hint"><b>◀▲▼▶</b> kiezen &nbsp;·&nbsp; <b>OK</b> ${nl ? 'aan/uit vinken (een mix kies je meteen)' : 'kies'} &nbsp;·&nbsp; <b>Terug</b> annuleren</div>`;
  $('#picker').classList.add('on');
  pickerPaint();
}
function pickerPaint() {
  const pk = S.picker;
  $('#picker').querySelectorAll('.pk-tile').forEach((el) => {
    el.classList.toggle('focus', el.dataset.k === pk.focus);
    el.classList.toggle('on', pk.sel.has(el.dataset.k));
  });
  const n = pk.sel.size, sel = $('#pkSel');
  const nameOf = (k) => (S.settings.src === 2 ? ((S.market || []).find((q) => q.slug === k) || {}).name || k : tileName(k));
  if (sel) sel.textContent = n ? `${n} gekozen: ${[...pk.sel].map(nameOf).join(', ')}` : 'Nog niets aangevinkt';
  const first = $('#picker').querySelector('.pk-tile');
  if (first && !$('#picker').querySelector('.pk-tile.focus')) { pk.focus = first.dataset.k; pickerPaint(); }
}
function pickerOk() {
  const pk = S.picker, k = pk.focus, st = S.settings;
  if (pk.opt != null) {
    st[pk.key] = +k;
    if (pk.key === 'music') Music.setVolume(MUSIC[st.music][1]);
    if (pk.key === 'src' && st.src === 2) { closePicker(true); S.focus = settingDefs().findIndex((d) => d[0] === 'market'); renderSettings(); return openPicker(); }
    return closePicker(true);
  }
  const tile = $('#picker').querySelector(`.pk-tile[data-k="${CSS.escape(k)}"]`);
  if (!tile) return;
  if (st.src === 1) { st.cat = +k; return closePicker(true); }
  if (tile.classList.contains('mix')) { st.ncat = catIdx(k); st.pick = null; return closePicker(true); }
  if (k === '@done') {
    if (!pk.sel.size) return toast(st.src === 2 ? 'Vink eerst een of meer quizzen aan' : 'Vink eerst een of meer categorieën aan (of kies een mix)');
    const list = [...pk.sel];
    if (st.src === 2) { st.mpick = list; return closePicker(true); }
    if (list.length === 1) { st.ncat = catIdx(list[0]); st.pick = null; } else st.pick = list;
    return closePicker(true);
  }
  if (pk.sel.has(k)) pk.sel.delete(k); else pk.sel.add(k);
  pickerPaint();
}
function closePicker(save) {
  if (!S.picker) return;
  if (save) saveSettings();
  S.picker = null;
  $('#picker').classList.remove('on');
  renderSettings();
}
// Move to the nearest tile in the arrow's direction (by position on screen, so it works across sections).
function pickerMove(dx, dy) {
  const tiles = [...$('#picker').querySelectorAll('.pk-tile')];
  const cur = tiles.find((el) => el.dataset.k === S.picker.focus) || tiles[0];
  const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  let best = null, bestD = Infinity;
  for (const el of tiles) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    // distance to the nearest point of the tile, so the wide Klaar bar is reachable from every column
    const x = dx ? r.left + r.width / 2 - cx : Math.max(r.left - cx, 0, cx - r.right) * Math.sign(r.left + r.width / 2 - cx);
    const y = r.top + r.height / 2 - cy;
    const along = dx ? x * dx : y * dy, across = dx ? Math.abs(y) : Math.abs(x);
    if (along <= 1) continue;
    const d = along + across * (dy ? 3 : 4); // prefer staying in the same row/column
    if (d < bestD) { bestD = d; best = el; }
  }
  if (best) { S.picker.focus = best.dataset.k; pickerPaint(); }
}
// Picker for the other lobby rows: one big tile per option, with an explanation. OK picks it straight away.
function openOptPicker(i) {
  const [key, label, opts] = settingDefs()[i], info = OPT_INFO[key] || [];
  S.picker = { opt: i, key, sel: new Set(), focus: String(S.settings[key] || 0) };
  const cols = opts.length <= 3 ? opts.length : opts.length === 4 ? 2 : 3;
  $('#picker').innerHTML = `<div class="pk-title">${esc(label)}</div>
    <div class="pk-opts" style="grid-template-columns:repeat(${cols}, minmax(0, 1fr))">${opts.map((o, j) =>
      `<div class="pk-tile pk-opt" data-k="${j}"><span class="pk-ic">${(info[j] || ['⚙️'])[0]}</span><span class="pk-nm">${esc(o)}</span>
        <span class="pk-desc">${esc((info[j] || [, ''])[1])}</span></div>`).join('')}</div>
    <div class="pk-hint"><b>◀▲▼▶</b> kiezen &nbsp;·&nbsp; <b>OK</b> kies &nbsp;·&nbsp; <b>Terug</b> annuleren</div>`;
  $('#picker').classList.add('on');
  pickerPaint();
}
function catLabel() {
  const st = S.settings, own = ownPick();
  if (st.src === 2) {
    const ps = (st.mpick || []).map((k) => (S.market || []).find((q) => q.slug === k)).filter(Boolean);
    return ps.length === 0 ? '🛒 Kies een quiz…' : ps.length === 1 ? `🛒 ${esc(ps[0].name)}` : `🛒 Mix van ${ps.length} quizzen`;
  }
  if (st.src !== 0) return esc((CATEGORIES[st.cat] || CATEGORIES[0])[1]);
  if (own) return `${own.slice(0, 4).map((x) => CAT_ICON[x] || '').join('')} Mix van ${own.length}`;
  const c = NL_CATS[st.ncat] || NL_CATS[0];
  return `${CAT_ICON[c[0]] || ''} ${esc(c[1])}`;
}

function changeSetting(i, dir) {
  const st = S.settings;
  const [key, , opts] = settingDefs()[i];
  if (key === 'market') {
    const m = S.market || [];
    if (!m.length) return toast('Nog geen quizzen op de marktplaats');
    const at = m.findIndex((q) => q.slug === (st.mpick || [])[0]);
    st.mpick = [m[((at < 0 ? -1 : at) + dir + m.length) % m.length].slug];
    return saveSettings(), renderSettings();
  }
  if (key === 'ncat' && ownPick()) st.pick = null; // cycling replaces a custom mix, starting from the current single choice
  st[key] = ((st[key] || 0) + dir + opts.length) % opts.length;
  saveSettings(); renderSettings();
  if (key === 'music') Music.setVolume(MUSIC[st.music][1]);
  if (key === 'src' && st.src === 2) loadMarket();
}

/* ---------- Questions from the Dutch bank ---------- */
const bankCache = {};
async function bankFile(slug) {
  if (!bankCache[slug]) {
    const m = slug.match(/^m~([a-z0-9-]+)~([a-z]+)$/); // marketplace quiz: one part per question kind
    bankCache[slug] = fetch(m ? `/api/market/${m[1]}/${m[2]}` : `/vragen/${BANK_FILE[slug] || slug}.json`).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    bankCache[slug].catch(() => delete bankCache[slug]);
  }
  return bankCache[slug];
}
function qid(slug, text) {
  let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return slug + ':' + (h >>> 0).toString(36);
}
// Picks unplayed questions (remembered across games on this TV), easiest first so a quiz builds up.
async function nlQuestions() {
  const st = S.settings, amount = COUNTS[st.count];
  const own = ownPick();
  const chosen = NL_CATS[st.ncat] || NL_CATS[0];
  if (st.src === 2 && !(st.mpick || []).length) throw new Error('Kies eerst een quiz van de marktplaats (Categorie → OK).');
  let slugs = st.src === 2 ? (st.mpick || []).flatMap((k) => (((S.market || []).find((q) => q.slug === k) || {}).parts || []).map((part) => `m~${k}~${part}`))
    : own ? own.slice() : MIXES[chosen[0]] ? MIXES[chosen[0]].slice() : chosen[0] ? [chosen[0]]
    : NL_CATS.slice(1).map((c) => c[0]).filter((x) => x[0] !== '@' && !BANK_FILE[x] && x !== 'wie');
  const isVote = (x) => x === 'wie' || x.endsWith('~vote');
  if (connectedPlayers().length < 3 && slugs.some(isVote)) { // voting on each other needs a few people
    if (slugs.every(isVote)) throw new Error('Voor "Wie van ons…?" zijn minstens 3 spelers nodig.');
    slugs = slugs.filter((x) => !isVote(x));
  }
  const files = await Promise.all(slugs.map((slug) => bankFile(slug)));
  const all = [];
  files.forEach((f, i) => f.items.forEach((r) => {
    if (ALIKE[slugs[i]] && (r[4] === 'overig' || f.items.filter((o) => o[4] === r[4]).length < 4)) return; // only birds with look-alikes
    all.push({ slug: slugs[i], file: f, r, id: qid(slugs[i], String(r[1]) + r[2]) });
  }));
  const level = { easy: 1, medium: 2, hard: 3 }[DIFFS[st.diff][0]];
  let pool = level ? all.filter((x) => x.r[0] === level || x.r[0] === 0) : all; // level 0 = fits any difficulty
  let fellBack = false;
  if (pool.length < amount) { pool = all; fellBack = !!level; }
  let seen;
  try { seen = new Set(JSON.parse(localStorage.getItem('qa_seen') || '[]')); } catch { seen = new Set(); }
  let fresh = pool.filter((x) => !seen.has(x.id));
  if (fresh.length < amount) { pool.forEach((x) => seen.delete(x.id)); fresh = pool; } // everything played: start over
  let pick;
  if (fellBack) {
    // Not enough at the chosen level: all of those first, then the nearest level.
    pick = shuffle(fresh.slice()).sort((x, y) => Math.abs(x.r[0] - level) - Math.abs(y.r[0] - level)).slice(0, amount);
  } else if (slugs.length === 1) pick = shuffle(fresh.slice()).slice(0, amount);
  else {
    // Mixed: spread over the categories instead of letting one dominate.
    const by = {};
    shuffle(fresh.slice()).forEach((x) => (by[x.slug] = by[x.slug] || []).push(x));
    const order = shuffle(Object.keys(by));
    pick = [];
    while (pick.length < amount && order.some((k) => by[k].length))
      for (const k of order) if (pick.length < amount && by[k].length) pick.push(by[k].shift());
  }
  // Songs need a fresh preview link; swap any that fail for another unplayed question.
  const spare = shuffle(fresh.filter((x) => !pick.includes(x)));
  pick = await Promise.all(pick.map(async (x) => {
    for (let cand = x, tries = 0; cand && tries < 4; tries++) {
      if (cand.file.type !== 'song') return cand;
      try {
        const r = await fetch(`/api/song/${cand.r[1]}`, { cache: 'no-store' });
        const j = r.ok ? await r.json() : null;
        if (j && j.preview) { cand.song = j; return cand; }
      } catch {}
      const i = spare.findIndex((y) => y.slug === x.slug); // same round type if possible
      cand = i >= 0 ? spare.splice(i, 1)[0] : spare.find((y) => y.file.type !== 'song');
      if (cand && cand.file.type !== 'song') { spare.splice(spare.indexOf(cand), 1); return cand; }
    }
    return null;
  }));
  pick = pick.filter(Boolean);
  if (!pick.length) throw new Error('Geen vragen kunnen laden. Controleer de internetverbinding.');
  pick.sort((a, b) => (a.r[0] || 2) - (b.r[0] || 2)); // easy first; level-less (vote) rounds count as medium
  pick.forEach((x) => seen.add(x.id));
  try { localStorage.setItem('qa_seen', JSON.stringify([...seen].slice(-3000))); } catch {}
  return { fellBack, list: pick.map(makeQuestion) };
}

// Three wrong options drawn from the same file: same group first (column groupIdx, if given), then similar difficulty.
function distractors(x, label, groupIdx) {
  const mine = label(x.r), g = groupIdx != null ? x.r[groupIdx] : null;
  const pool = shuffle(x.file.items.filter((r) => label(r) !== mine)).sort((a, b) =>
    (g != null ? (b[groupIdx] === g) - (a[groupIdx] === g) : 0) || Math.abs(a[0] - x.r[0]) - Math.abs(b[0] - x.r[0]));
  return [...new Set(pool.map(label))].slice(0, 3);
}
function makeQuestion(x) {
  const { r, file } = x;
  const lvl = r[0];
  const base = { kind: 'multiple', cat: file.name, diff: DIFF_NL[['', 'easy', 'medium', 'hard'][lvl]] || '' };
  const build = (question, correct, wrong, extra = {}) => {
    const answers = shuffle([correct, ...wrong]);
    return Object.assign(base, { question, answers, correctIdx: answers.indexOf(correct) }, extra);
  };
  switch (file.type) {
    case 'flag': {
      const label = (q) => q[2];
      return build('Van welk land is deze vlag?', r[2], distractors(x, label), { media: { kind: 'flag', src: `/vlaggen/${r[1]}.png` } });
    }
    case 'logo': {
      const label = (q) => q[2];
      return build('Welk merk is dit?', r[2], distractors(x, label, 3), { media: { kind: 'logo', src: r[1] } });
    }
    case 'album': {
      const label = (q) => q[3];
      return build('Van wie is dit album?', r[3], distractors(x, label), { media: { kind: 'album', src: r[1] }, after: `${r[2]} – ${r[3]}` });
    }
    case 'bird': {
      const en = x.slug.startsWith('birds'), alike = !!ALIKE[x.slug], label = (q) => (en ? q[3] : q[2]);
      return build(en ? 'Which bird is this?' : 'Welke vogel is dit?', label(r), distractors(x, label, alike ? 4 : null),
        { cat: alike ? (en ? 'Birds: look-alikes' : 'Vogels: lijken op elkaar') : en ? 'Birds' : file.name, media: { kind: 'bird', src: r[1] }, after: en ? `${r[3]} (${r[2]})` : `${r[2]} (${r[3]})` });
    }
    case 'animal': {
      const label = (q) => q[2];
      return build('Welk dier is dit?', r[2], distractors(x, label), { media: { kind: 'bird', src: r[1] }, after: r[2] });
    }
    case 'picture': { // marketplace: [lvl, imageUrl, question, correct, ...wrong]
      const [, src, question, correct, ...wrong] = r;
      return build(question || 'Wat zie je hier?', correct, wrong, { media: { kind: 'bird', src }, after: correct });
    }
    case 'estimate':
      return Object.assign(base, { kind: 'estimate', question: r[1], answer: r[2], unit: r[3] || '', timeMs: Math.max(S.baseLimit, 20000) });
    case 'order': {
      const items = r[2].map(([label, , shown], i) => ({ label, shown, pos: i })); // listed in the right order
      return Object.assign(base, { kind: 'order', question: r[1], items: shuffle(items.slice()), correct: items, timeMs: Math.max(S.baseLimit, 25000) });
    }
    case 'tf': {
      const answers = ['Waar', 'Niet waar'];
      return Object.assign(base, { question: r[1], answers, correctIdx: r[2] ? 0 : 1, timeMs: 6000, introMs: 2500 });
    }
    case 'vote':
      return Object.assign(base, { kind: 'vote', question: r[1], diff: '', timeMs: 20000 });
    case 'song': {
      const label = (q) => `${q[2]} – ${q[3]}`;
      return build('Welk nummer hoor je?', label(r), distractors(x, label),
        { media: { kind: 'song', src: x.song.preview, cover: x.song.cover }, after: `🎵 ${label(r)}` });
    }
    default: {
      const [, question, correct, ...wrong] = r;
      const q = build(question, correct, wrong);
      if (q.answers.length === 2 && q.answers.some((a) => /^ja\b/i.test(a)) && q.answers.some((a) => /^nee\b/i.test(a))) {
        q.answers.sort((a) => (/^ja\b/i.test(a) ? -1 : 1)); // yes/no: always Ja first
        q.correctIdx = q.answers.indexOf(correct);
      }
      return q;
    }
  }
}

/* ---------- Pictures and song clips on the question screen ---------- */
let clip = null;
function stopClip(fadeMs = 0) {
  const a = clip; clip = null;
  if (!a) return;
  if (!fadeMs) { a.pause(); a.src = ''; return; }
  const v0 = a.volume, t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / fadeMs);
    a.volume = v0 * (1 - k);
    if (k < 1) requestAnimationFrame(step); else { a.pause(); a.src = ''; }
  };
  step();
}
function setupMedia(q) {
  const box = $('#qMedia');
  stopClip();
  box.className = 'qmedia';
  box.innerHTML = '';
  $('#question').classList.toggle('has-media', !!q.media);
  if (!q.media) return;
  const m = q.media;
  box.classList.add('m-' + m.kind);
  if (m.kind === 'song') {
    box.innerHTML = '<div class="vinyl"><i></i></div><div class="eq"><b></b><b></b><b></b><b></b><b></b></div>';
    clip = new Audio(m.src);
    clip.preload = 'auto';
    clip.load();
    return;
  }
  const img = new Image();
  img.src = m.src;
  img.alt = '';
  if (m.kind === 'logo') {
    // Start zoomed in on a random spot, zoom out while the timer runs.
    img.style.transformOrigin = `${20 + Math.random() * 60}% ${25 + Math.random() * 50}%`;
    img.style.transform = 'scale(4)';
  }
  box.appendChild(img);
}
function startMedia(q) {
  if (!q.media) return;
  const box = $('#qMedia'), img = box.querySelector('img'), dur = Math.round(S.limitMs * 0.75);
  if (q.media.kind === 'song' && clip) {
    box.classList.add('playing');
    clip.currentTime = 0;
    clip.play().catch(() => {});
  } else if (q.media.kind === 'logo' && img) {
    img.style.transition = `transform ${dur}ms cubic-bezier(.15,.55,.35,1)`;
    void img.offsetWidth; img.style.transform = 'scale(1)'; // reflow first so the transition runs
  } else if (q.media.kind === 'album' && img) {
    img.style.transition = `filter ${dur}ms cubic-bezier(.3,.5,.5,1)`;
    void img.offsetWidth; box.classList.add('sharp');
  }
}
function revealMedia(q) {
  if (!q.media) return;
  const box = $('#qMedia'), img = box.querySelector('img');
  if (img) { img.style.transition = 'transform .6s ease, filter .6s ease'; img.style.transform = 'scale(1)'; box.classList.add('sharp'); }
  if (q.media.kind === 'song') {
    box.classList.remove('playing');
    if (q.media.cover) box.innerHTML = `<img src="${esc(q.media.cover)}" alt="">`;
    stopClip(4000);
  }
  if (q.after) $('#qText').textContent = q.after;
}

/* ---------- Questions from Open Trivia DB ---------- */
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function otdb(path) {
  const r = await fetch('/api/otdb/' + path, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function getToken() {
  if (S.otdbToken) return S.otdbToken;
  try {
    const j = await otdb('api_token.php?command=request');
    if (j.response_code === 0) { S.otdbToken = j.token; localStorage.setItem('qa_otdb_token', j.token); }
  } catch {}
  return S.otdbToken;
}

async function fetchQuestions() {
  const st = S.settings;
  const amount = COUNTS[st.count];
  const attempts = [
    { cat: CATEGORIES[st.cat][0], diff: DIFFS[st.diff][0] },
    { cat: CATEGORIES[st.cat][0], diff: '' },
    { cat: 0, diff: DIFFS[st.diff][0] },
    { cat: 0, diff: '' },
  ];
  await getToken();
  let tokenReset = false;
  for (let a = 0; a < attempts.length; a++) {
    const { cat, diff } = attempts[a];
    if (a > 0 && attempts[a - 1].cat === cat && attempts[a - 1].diff === diff) continue;
    let q = `api.php?amount=${amount}&encode=url3986`;
    if (cat) q += `&category=${cat}`;
    if (diff) q += `&difficulty=${diff}`;
    for (let tries = 0; tries < 4; tries++) {
      const j = await otdb(q + (S.otdbToken ? `&token=${S.otdbToken}` : ''));
      if (j.response_code === 0) return { list: j.results, fellBack: a > 0 };
      if (j.response_code === 5) { $('#loadingSub').textContent = 'Even geduld, Open Trivia DB vraagt om rustig aan te doen…'; await sleep(2000); continue; }
      if (j.response_code === 4 && S.otdbToken && !tokenReset) { // token exhausted: reset it
        tokenReset = true;
        await otdb(`api_token.php?command=reset&token=${S.otdbToken}`).catch(() => {});
        continue;
      }
      if (j.response_code === 3) { S.otdbToken = ''; localStorage.removeItem('qa_otdb_token'); await getToken(); continue; }
      break; // code 1 (not enough questions) or unknown: try a broader query
    }
  }
  throw new Error('Geen vragen gevonden voor deze instellingen.');
}

function normalize(r) {
  const question = dec(r.question);
  const correct = dec(r.correct_answer);
  const cat = dec(r.category);
  let answers, correctIdx;
  if (r.type === 'boolean') {
    answers = ['Waar', 'Niet waar'];
    correctIdx = correct === 'True' ? 0 : 1;
  } else {
    answers = shuffle([correct, ...r.incorrect_answers.map(dec)]);
    correctIdx = answers.indexOf(correct);
  }
  return { question, answers, correctIdx, kind: r.type, cat: catNl(cat), diff: DIFF_NL[r.difficulty] || '' };
}
function catNl(otdbName) {
  const map = {
    'General Knowledge': 9, 'Entertainment: Books': 10, 'Entertainment: Film': 11, 'Entertainment: Music': 12,
    'Entertainment: Musicals & Theatres': 13, 'Entertainment: Television': 14, 'Entertainment: Video Games': 15,
    'Entertainment: Board Games': 16, 'Science & Nature': 17, 'Science: Computers': 18, 'Science: Mathematics': 19,
    'Mythology': 20, 'Sports': 21, 'Geography': 22, 'History': 23, 'Politics': 24, 'Art': 25, 'Celebrities': 26,
    'Animals': 27, 'Vehicles': 28, 'Entertainment: Comics': 29, 'Science: Gadgets': 30,
    'Entertainment: Japanese Anime & Manga': 31, 'Entertainment: Cartoon & Animations': 32,
  };
  return CAT_NAME[map[otdbName]] || otdbName;
}

async function startGame() {
  if (!connectedPlayers().length) { toast('Er moet minstens één speler meedoen'); return; }
  clearTimers();
  S.phase = 'loading';
  $('#loadingMsg').textContent = 'Vragen ophalen…';
  $('#loadingSub').textContent = '';
  show('loading');
  sendAll({ type: 'lobby' });
  try {
    const nl = S.settings.src !== 1; // Dutch bank and marketplace use the same question format
    S.baseLimit = TIMES[S.settings.time] * 1000;
    const { list, fellBack } = nl ? await nlQuestions() : await fetchQuestions();
    if (S.phase !== 'loading') return; // cancelled
    S.questions = nl ? list : list.map(normalize);
    if (fellBack) toast('Te weinig vragen voor die keuze, dus een bredere mix');
    S.buzzMode = S.settings.mode === 1;
    S.mixMode = S.settings.mode === 2;
    S.elim = S.settings.mode === 3;  // Afvaller: wrong = out
    S.flat = S.settings.mode === 4;  // Geen haast: no speed bonus
    S.questions.forEach((q) => (q.buzz = false));
    if (S.mixMode) { // Gemengd: a configurable share of the multiple-choice questions become buzzer questions, at random
      const mc = S.questions.filter((q) => q.kind === 'multiple');
      const n = Math.max(1, Math.round(mc.length * (BUZZ_MIX[S.settings.buzzmix] ?? 25) / 100));
      shuffle(mc).slice(0, n).forEach((q) => (q.buzz = true));
    }
    setupTeams();
    S.wagerDone = false;
    if (S.settings.final && S.questions.length > 1) { // last question becomes the all-or-nothing one; it must be multiple choice
      const i = S.questions.map((q) => q.kind === 'multiple' && !q.media).lastIndexOf(true);
      const j = i >= 0 ? i : S.questions.map((q) => q.kind === 'multiple').lastIndexOf(true);
      if (j >= 0) { const [q] = S.questions.splice(j, 1); q.wager = true; S.questions.push(q); }
    }
    S.players.forEach((p) => { p.score = 0; p.streak = 0; p.last = null; p.out = false; p.outAt = null; p.jokers = S.settings.jokers || 0; });
    S.qi = -1;
    nextQuestion();
  } catch (e) {
    if (S.phase !== 'loading') return;
    S.phase = 'error';
    $('#errorMsg').textContent = 'Kon geen vragen ophalen';
    $('#errorSub').textContent = /HTTP|fetch|Failed|network/i.test(e.message)
      ? 'Controleer of de tv verbinding heeft met internet.' : e.message;
    show('error');
    Music.stop();
  }
}

/* ---------- Question flow ---------- */
function clearTimers() { clearInterval(S.tick); clearTimeout(S.advanceTimer); S.tick = null; S.advanceTimer = null; S.adv = null; }
// The "next step" timer, remembered so a pause can stop it and resume it with the time that was left.
function later(fn, ms) { clearTimeout(S.advanceTimer); S.adv = { fn, due: performance.now() + ms }; S.advanceTimer = setTimeout(() => { S.adv = null; fn(); }, ms); }

/* ---------- Pause (remote ▲/▼ or play/pause during a game) ---------- */
const PAUSABLE = ['intro', 'question', 'reveal', 'scores', 'wager'];
function pauseGame() {
  if (S.paused || !PAUSABLE.includes(S.phase)) return;
  S.paused = { at: performance.now(), left: S.adv ? Math.max(0, S.adv.due - performance.now()) : null, fn: S.adv && S.adv.fn, clip: !!(clip && !clip.paused) };
  clearTimeout(S.advanceTimer); S.advanceTimer = null;
  if (clip) clip.pause();
  try { getAudio().suspend(); } catch {}
  $('#stage').classList.add('paused');
  sendAll({ type: 'paused' });
}
function resumeGame() {
  const pz = S.paused;
  if (!pz) return;
  S.paused = null;
  const d = performance.now() - pz.at;
  S.qStart += d;
  if (S.buzz && S.buzz.current) S.buzz.at += d;
  if (S.wagerStart) S.wagerStart += d;
  if (pz.fn) later(pz.fn, pz.left);
  try { getAudio().resume(); } catch {}
  if (pz.clip && clip) clip.play().catch(() => {});
  $('#stage').classList.remove('paused');
  S.players.forEach((p) => sendTo(p, resumePayload(p)));
}
function resumePayload(p) {
  const now = performance.now(), m = { type: 'resumed' };
  if (S.phase === 'question') {
    if (S.buzzQ) m.leftMs = S.buzz.current === p ? buzzMs() - (now - S.buzz.at) : null;
    else m.leftMs = S.limitMs - (now - S.qStart);
  } else if (S.phase === 'wager') m.leftMs = WAGER_MS - (now - S.wagerStart);
  if (m.leftMs != null) m.leftMs = Math.max(0, Math.round(m.leftMs));
  return m;
}
function unpauseQuietly() { // leaving the game while paused
  if (!S.paused) return;
  S.paused = null;
  try { getAudio().resume(); } catch {}
  $('#stage').classList.remove('paused');
}

function nextQuestion() {
  clearTimers();
  const last = S.questions.length - 1;
  if (S.qi + 1 === last && S.questions[last].wager && !S.wagerDone) return showWager();
  S.qi++;
  if (S.qi >= S.questions.length) return showFinal();
  const q = S.questions[S.qi];
  S.limitMs = q.timeMs || S.baseLimit;
  S.buzzQ = (S.buzzMode || (S.mixMode && q.buzz)) && q.kind === 'multiple' && !q.wager;
  const intro = q.introMs || INTRO_MS;
  S.answers = new Map();
  S.doubles = new Set();
  S.canDouble = !!S.settings.jokers && q.kind === 'multiple' && !S.buzzQ && !q.wager;
  renderGambles();
  S.phase = 'intro';
  const el = $('#question');
  el.classList.remove('reveal');
  el.classList.add('intro');
  el.style.setProperty('--intro', intro + 'ms');
  // restart intro bar animation
  const bar = el.querySelector('.introbar i'); bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
  $('#qNum').textContent = `Vraag ${S.qi + 1} van ${S.questions.length}`;
  $('#qCat').textContent = q.wager ? '💰 Inzetvraag' : [S.elim ? `💀 nog ${alivePlayers().length} over` : '', S.mixMode && q.kind === 'multiple' ? (S.buzzQ ? '🔔 Buzzer' : '✋ Iedereen') : '', q.cat, q.diff].filter(Boolean).join(' · ');
  $('#question').classList.toggle('buzzq', !!S.buzzQ);
  $('#qText').textContent = q.question;
  el.classList.toggle('special', q.kind !== 'multiple');
  if (q.kind === 'multiple') {
    $('#answers').className = 'answers' + (q.answers.length === 2 ? ' two' : '');
    $('#answers').innerHTML = q.answers.map((a, i) =>
      `<div class="ans a${i}" data-i="${i}">${SHAPES[i]}<span class="txt">${esc(a)}</span><span class="count">0</span></div>`).join('');
  } else renderPanel(q);
  $('#answeredNum').textContent = '0';
  $('#answeredLbl').textContent = S.buzzQ ? 'gebuzzd' : q.kind === 'vote' ? 'stemmen' : 'antwoorden';
  S.buzz = { current: null, at: 0, out: new Set(), removed: new Set(), log: [] };
  hideBuzzBanner();
  setTimer(S.limitMs);
  setupMedia(q);
  show('question');
  if ((q.media && q.media.kind === 'song') || S.settings.music === 1) Music.stop(); else { Music.play('question'); Music.hurry(false); }
  sendAll((p) => ({ type: 'get-ready', idx: S.qi + 1, total: S.questions.length, buzz: !!S.buzzQ, out: !!p.out,
    jokers: S.canDouble ? p.jokers : 0, alive: S.elim ? alivePlayers().length : 0 }));
  later(openAnswers, intro);
}

function openAnswers() {
  S.phase = 'question';
  $('#question').classList.remove('intro');
  S.qStart = performance.now();
  S.expected = new Set(connectedPlayers().filter((p) => !p.out).map((p) => p.token)); // who we wait for this round
  const q = S.questions[S.qi];
  const isSong = q.media && q.media.kind === 'song';
  if (!isSong) sfx.go();
  startMedia(q);
  if (q.kind === 'vote') S.voteList = connectedPlayers().map((p) => p.token);
  sendAll((p) => (p.out ? outPayload() : S.buzzQ ? buzzerPayload(p) : questionPayload(p)));
  let lastSec = -1;
  S.tick = setInterval(() => {
    if (S.paused) return;
    if (S.buzzQ && S.buzz.current) { // clock is paused while someone answers
      const left = buzzMs() - (performance.now() - S.buzz.at);
      $('#buzzBar').style.width = Math.max(0, 100 * left / buzzMs()) + '%';
      if (left <= 0) buzzWrong(S.buzz.current, -1);
      return;
    }
    const left = Math.max(0, S.limitMs - (performance.now() - S.qStart));
    setTimer(left);
    const sec = Math.ceil(left / 1000);
    if (sec !== lastSec && sec <= 5 && sec > 0 && !isSong) { sfx.tick(); Music.hurry(true); }
    lastSec = sec;
    if (left <= 0) reveal();
  }, 100);
}

function setTimer(leftMs) {
  $('#timerNum').textContent = Math.ceil(leftMs / 1000);
  $('#timer').style.setProperty('--p', (100 * leftMs / S.limitMs).toFixed(1) + '%');
}

function questionPayload(p) {
  const q = S.questions[S.qi];
  const left = Math.max(0, S.limitMs - (performance.now() - S.qStart));
  const m = { type: 'question', kind: q.kind, idx: S.qi + 1, total: S.questions.length, question: q.question, leftMs: Math.round(left), limitMs: S.limitMs };
  if (q.kind === 'multiple') m.answers = q.answers;
  if (q.kind === 'estimate') m.unit = q.unit;
  if (q.kind === 'order') m.items = q.items.map((it) => it.label);
  if (q.kind === 'vote') m.players = S.voteList.map((t, i) => { const o = S.players.get(t); return { i, name: o.name, avatar: o.avatar, me: !!p && o === p }; });
  if (q.wager && p) m.bet = S.wagers.get(p.token) || 0;
  if (S.canDouble && p) { m.jokers = p.jokers; m.doubled = S.doubles.has(p.token); }
  return m;
}

function onAnswer(p, d) {
  if (S.phase !== 'question' || d.idx !== S.qi + 1 || S.answers.has(p.token) || p.out) return;
  const q = S.questions[S.qi], a = { ms: performance.now() - S.qStart };
  if (q.kind === 'multiple') {
    a.choice = d.choice | 0;
    if (a.choice < 0 || a.choice >= q.answers.length) return;
  } else if (q.kind === 'estimate') {
    a.value = Number(d.value);
    if (!Number.isFinite(a.value) || a.value < 0 || a.value > 1e12) return;
  } else if (q.kind === 'order') {
    const o = Array.isArray(d.order) ? d.order.map((x) => x | 0) : [];
    if (o.length !== q.items.length || new Set(o).size !== o.length || o.some((x) => x < 0 || x >= q.items.length)) return;
    a.order = o; // indices into q.items, in the order the player put them
  } else if (q.kind === 'vote') {
    a.vote = d.vote | 0;
    if (a.vote < 0 || a.vote >= S.voteList.length || S.voteList[a.vote] === p.token) return;
  }
  S.answers.set(p.token, a);
  sendTo(p, lockedPayload(p));
  $('#answeredNum').textContent = S.answers.size;
  maybeAllAnswered();
}
function lockedPayload(p) {
  return S.doubles && S.doubles.has(p.token) ? { type: 'locked', title: 'Antwoord verstuurd', sub: '🃏 Joker ingezet. Spannend…' } : { type: 'locked' };
}
function outPayload() { return { type: 'locked', title: '💀 Je ligt eruit', sub: 'Kijk mee hoe de rest het doet…' }; }
function alivePlayers() { return [...S.players.values()].filter((p) => !p.out); }

/* ---------- Jokers: double points (or −500) on one question, chosen on the phone before answering ---------- */
function onDouble(p, d) {
  if (!S.canDouble || (S.phase !== 'question' && S.phase !== 'intro') || d.idx !== S.qi + 1) return;
  if (S.doubles.has(p.token) || S.answers.has(p.token) || p.out || !(p.jokers > 0)) return;
  p.jokers--;
  S.doubles.add(p.token);
  sendTo(p, { type: 'doubled', jokers: p.jokers });
  renderGambles(true);
  beep(660, 0.1, 'triangle', 0.15); beep(990, 0.14, 'triangle', 0.15, 0.1);
}
// The strip on the question screen showing who is gambling this round (green/red after the reveal).
function renderGambles(pop) {
  const el = $('#gambles');
  const list = [...(S.doubles || [])].map((t) => S.players.get(t)).filter(Boolean);
  el.classList.toggle('on', list.length > 0);
  el.innerHTML = list.length ? `<span class="gb-lbl">🃏 Joker:</span>` + list.map((o, i) => {
    const res = S.phase === 'reveal' && o.last ? (o.last.correct ? 'won' : 'lost') : '';
    return `<span class="gb ${res} ${pop && i === list.length - 1 ? 'pop' : ''}">${o.avatar} ${esc(o.name)}${res ? (res === 'won' ? ' ✓' : ' ✗') : ''}</span>`;
  }).join('') : '';
}
// Afvaller: whoever got it wrong is out, unless that would be everyone left.
function eliminate(q) {
  const alive = alivePlayers();
  const ok = (p) => (q.kind === 'multiple' ? !!(p.last && p.last.correct) : !!(p.last && p.last.points > 0));
  const losers = alive.filter((p) => !ok(p));
  if (!losers.length) return;
  if (losers.length === alive.length) {
    alive.forEach((p) => { if (p.last) p.last.sub = 'Iedereen fout, dus niemand ligt eruit!'; });
    toast('Iedereen fout: niemand ligt eruit!');
    return;
  }
  const left = alive.length - losers.length;
  losers.forEach((p) => { p.out = true; p.outAt = S.qi; p.last = Object.assign(p.last || {}, { title: '💀 Je ligt eruit!', sub: `Er ${left === 1 ? 'is' : 'zijn'} nog ${left} over` }); });
  alive.filter((p) => !p.out).forEach((p) => { if (p.last && !p.last.sub) p.last.sub = `Je bent nog in de race! Nog ${left} over`; });
  toast(`💀 ${losers.map((o) => o.name).join(', ')} ${losers.length === 1 ? 'ligt' : 'liggen'} eruit`);
}
function maybeAllAnswered() {
  const waiting = [...(S.expected || [])];
  if (waiting.length && waiting.every((t) => S.answers.has(t))) setTimeout(() => { if (S.phase === 'question') reveal(); }, 400);
}

function reveal() {
  if (S.phase !== 'question') return;
  clearTimers();
  S.phase = 'reveal';
  const q = S.questions[S.qi];
  const counts = (q.answers || []).map(() => 0);
  hideBuzzBanner();
  if (S.buzzQ) S.players.forEach((p) => {
    const before = rankOf(p);
    const mine = S.buzz.log.filter((e) => e.p === p);
    const right = mine.find((e) => e.correct);
    const points = mine.reduce((t, e) => t + e.points, 0);
    mine.forEach((e) => { if (e.choice >= 0) counts[e.choice]++; });
    p.score += points;
    p.last = { answered: mine.length > 0, correct: !!right, points, buzz: true, before };
  });
  else if (q.kind !== 'multiple') scoreSpecial(q);
  else S.players.forEach((p) => {
    const a = S.answers.get(p.token);
    const before = rankOf(p);
    if (q.wager) { // all or nothing: win or lose the stake, no time bonus
      const bet = S.wagers.get(p.token) || 0, correct = !!a && a.choice === q.correctIdx;
      if (a) counts[a.choice]++;
      p.score += correct ? bet : -bet;
      p.last = { answered: !!a, correct, points: correct ? bet : -bet, choice: a && a.choice, before,
        title: correct ? (bet ? `Gewonnen! +${bet}` : 'Goed! Maar je zette niets in') : bet ? `Verloren: −${bet}` : (a ? 'Fout, maar je zette niets in' : 'Te laat') };
      return;
    }
    if (!a) { p.last = { answered: false, correct: false, points: 0 }; p.streak = 0; }
    else {
      counts[a.choice]++;
      const correct = a.choice === q.correctIdx;
      // Kahoot-style: 1000 for an instant answer, sliding to 500 at the buzzer ("Geen haast": always 1000).
      let points = correct ? (S.flat ? 1000 : Math.round(1000 * (1 - Math.min(1, a.ms / S.limitMs) / 2))) : 0;
      if (correct) { p.streak++; if (p.streak >= 3 && !S.flat) points += Math.min(500, (p.streak - 2) * 100); } else p.streak = 0;
      p.score += points;
      p.last = { answered: true, correct, points, choice: a.choice };
    }
    if (S.doubles.has(p.token)) { // joker
      const won = p.last.correct, extra = won ? p.last.points : -DOUBLE_PENALTY;
      p.score += extra;
      p.last.points += extra;
      p.last.doubled = true;
      p.last.title = won ? `🃏 Joker: dubbel! +${p.last.points}` : `🃏 Joker kwijt: −${DOUBLE_PENALTY}`;
      p.last.sub = `Nog ${p.jokers} ${p.jokers === 1 ? 'joker' : 'jokers'} over`;
    }
    p.last.before = before;
  });
  if (S.elim) eliminate(q);
  renderGambles();
  const el = $('#question');
  el.classList.add('reveal');
  if (q.kind === 'multiple') el.querySelectorAll('.ans').forEach((a, i) => {
    a.classList.add(i === q.correctIdx ? 'right' : 'wrong');
    a.querySelector('.count').textContent = counts[i];
  });
  else revealPanel(q);
  setTimer(0);
  Music.stop(0.25);
  revealMedia(q);
  sfx.reveal();
  sendAll((p) => resultPayload(p));
  later(showScores, 5000);
}

/* ---------- Buzzer mode: first to buzz may answer; wrong costs points and passes the turn ---------- */
function buzzerPayload(p) {
  const q = S.questions[S.qi], b = S.buzz;
  const left = Math.max(0, S.limitMs - ((b.current ? b.at : performance.now()) - S.qStart));
  return {
    type: 'buzzer', idx: S.qi + 1, total: S.questions.length, question: q.question,
    out: b.out.has(p.token), busy: b.current ? { name: b.current.name, avatar: b.current.avatar } : null,
    leftMs: Math.round(left), limitMs: S.limitMs, paused: !!b.current,
  };
}
function yourTurnPayload() {
  const q = S.questions[S.qi];
  const left = Math.max(0, buzzMs() - (performance.now() - S.buzz.at));
  return { type: 'your-turn', idx: S.qi + 1, total: S.questions.length, question: q.question, answers: q.answers,
    removed: [...S.buzz.removed], leftMs: Math.round(left), limitMs: buzzMs() };
}
function onBuzz(p, d) {
  const b = S.buzz;
  if (!S.buzzQ || S.phase !== 'question' || d.idx !== S.qi + 1 || b.current || b.out.has(p.token)) return;
  b.current = p; b.at = performance.now();
  sfx.buzz();
  Music.hurry(false);
  if (clip) clip.volume = 0.25;
  $('#buzzWho').innerHTML = `<span class="av">${p.avatar}</span>${esc(p.name)}`;
  $('#buzzBar').style.width = '100%';
  $('#buzzBanner').classList.add('on');
  $('#answeredNum').textContent = new Set(b.log.map((e) => e.p).concat(p)).size;
  sendTo(p, yourTurnPayload());
  S.players.forEach((o) => { if (o !== p && !b.out.has(o.token)) sendTo(o, buzzerPayload(o)); }); // players who are out keep their 'wrong' screen
}
function onBuzzAnswer(p, d) {
  const b = S.buzz, q = S.questions[S.qi];
  if (S.phase !== 'question' || b.current !== p || d.idx !== S.qi + 1) return;
  const choice = d.choice | 0;
  if (choice < 0 || choice >= q.answers.length || b.removed.has(choice)) return;
  if (choice !== q.correctIdx) return buzzWrong(p, choice);
  const elapsed = b.at - S.qStart;
  const points = Math.round(1000 * (1 - Math.min(1, elapsed / S.limitMs) / 2));
  b.log.push({ p, name: p.name, choice, correct: true, points });
  b.current = null;
  sendTo(p, { type: 'locked', buzz: 'right' });
  reveal();
}
function buzzWrong(p, choice) {
  const b = S.buzz, q = S.questions[S.qi];
  b.log.push({ p, name: p.name, choice, correct: false, points: -BUZZ_PENALTY });
  b.out.add(p.token);
  b.current = null;
  if (choice >= 0) {
    b.removed.add(choice);
    const el = $('#answers').children[choice];
    el.classList.add('out');
    el.insertAdjacentHTML('beforeend', `<span class="who">${p.avatar} −${BUZZ_PENALTY}</span>`);
  }
  sfx.wrong();
  if (clip) clip.volume = 1;
  sendTo(p, { type: 'locked', buzz: choice >= 0 ? 'wrong' : 'slow', penalty: BUZZ_PENALTY });
  S.qStart += performance.now() - b.at; // resume the clock where it stopped
  hideBuzzBanner();
  const left = q.answers.length - b.removed.size;
  const canBuzz = connectedPlayers().some((o) => !b.out.has(o.token));
  if (left <= 1 || !canBuzz) return setTimeout(() => reveal(), 900);
  S.players.forEach((o) => { if (!b.out.has(o.token)) sendTo(o, buzzerPayload(o)); });
}
function hideBuzzBanner() { $('#buzzBanner').classList.remove('on'); }

/* ---------- Special rounds: estimate, order, vote ---------- */
const fmt = (n, q) => (q && !q.unit ? String(n) : Number(n).toLocaleString('nl-NL')); // no unit = a year: no thousands dot
const LETTERS = 'ABCD';
function answerText(q) {
  if (q.kind === 'estimate') return `${fmt(q.answer, q)} ${q.unit}`.trim();
  if (q.kind === 'order') return q.correct.map((it) => it.label).join(' → ');
  if (q.kind === 'vote') return (S.voteTop || []).map((t) => S.players.get(t)?.name).filter(Boolean).join(' & ') || 'niemand';
  return q.answers[q.correctIdx];
}
function renderPanel(q) {
  const el = $('#panel');
  if (q.kind === 'estimate') el.innerHTML = `<div class="pn-hint">✍️ Typ je schatting op je telefoon</div>${q.unit ? `<div class="pn-unit">in ${esc(q.unit)}</div>` : ''}`;
  else if (q.kind === 'order') el.innerHTML = `<div class="oc-row">${q.items.map((it, i) => `<div class="oc a${i}"><b>${LETTERS[i]}</b>${esc(it.label)}</div>`).join('')}</div>
    <div class="pn-sub">Zet ze op je telefoon op volgorde</div>`;
  else if (q.kind === 'vote') el.innerHTML = `<div class="pn-hint">🗳️ Stem op je telefoon</div><div class="pn-sub">Je kunt niet op jezelf stemmen</div>`;
}
function revealPanel(q) {
  const el = $('#panel');
  if (q.kind === 'estimate') {
    const g = [...S.answers.entries()].map(([t, a]) => ({ p: S.players.get(t), v: a.value, d: Math.abs(a.value - q.answer) }))
      .filter((x) => x.p).sort((a, b) => a.d - b.d).slice(0, 6);
    el.innerHTML = `<div class="pn-answer">${fmt(q.answer, q)} <small>${esc(q.unit)}</small></div>
      <div class="guesses">${g.map((x, i) => `<div class="gs ${i === 0 ? 'best' : ''}"><span class="av">${x.p.avatar}</span>${esc(x.p.name)}<b>${fmt(x.v, q)}</b></div>`).join('') || '<div class="pn-sub">Niemand heeft geschat</div>'}</div>`;
  } else if (q.kind === 'order') {
    el.innerHTML = `<div class="oc-row">${q.correct.map((it, i) => `<div class="oc right" style="animation-delay:${i * 150}ms"><b>${i + 1}</b>${esc(it.label)}${it.shown ? `<small>${esc(it.shown)}</small>` : ''}</div>`).join('')}</div>`;
  } else if (q.kind === 'vote') {
    const tally = S.voteTally || [];
    const top = tally.map((n, i) => ({ n, p: S.players.get(S.voteList[i]) })).filter((x) => x.n && x.p).sort((a, b) => b.n - a.n).slice(0, 3);
    const max = top.length ? top[0].n : 1;
    el.innerHTML = top.length ? `<div class="votes">${top.map((x, i) => `<div class="vt ${i === 0 ? 'best' : ''}"><span class="av">${x.p.avatar}</span><span class="nm">${esc(x.p.name)}</span>
      <span class="bar"><i style="width:${(100 * x.n / max).toFixed(0)}%"></i></span><b>${x.n}</b></div>`).join('')}</div>` : '<div class="pn-hint">Niemand heeft gestemd</div>';
  }
}
function scoreSpecial(q) {
  const list = [...S.players.values()];
  const befores = new Map(list.map((p) => [p, rankOf(p)]));
  const set = (p, points, correct, answered, title, sub) => {
    p.score += points;
    if (correct) p.streak++; else p.streak = 0;
    p.last = { answered, correct, points, title, sub, before: befores.get(p) };
  };
  if (q.kind === 'estimate') {
    const diffs = list.filter((p) => S.answers.has(p.token)).map((p) => Math.abs(S.answers.get(p.token).value - q.answer));
    list.forEach((p) => {
      const a = S.answers.get(p.token);
      if (!a) return set(p, 0, false, false, 'Geen schatting', `Het antwoord was ${answerText(q)}`);
      const d = Math.abs(a.value - q.answer), rank = diffs.filter((x) => x < d).length;
      const points = ([1000, 700, 500][rank] || 250) + (d === 0 ? 250 : 0);
      set(p, points, rank === 0, true, d === 0 ? 'Precies goed! 🎯' : rank === 0 ? 'Het dichtst bij!' : `${rank + 1}e beste schatting`,
        `Jij: ${fmt(a.value, q)} · antwoord: ${answerText(q)}`);
    });
  } else if (q.kind === 'order') {
    list.forEach((p) => {
      const a = S.answers.get(p.token);
      if (!a) return set(p, 0, false, false, 'Te laat!', answerText(q));
      const good = a.order.filter((idx, pos) => q.items[idx].pos === pos).length;
      set(p, good * 250, good === q.items.length, true, good === q.items.length ? 'Alles goed!' : `${good} van ${q.items.length} goed`, answerText(q));
    });
  } else if (q.kind === 'vote') {
    const tally = S.voteList.map(() => 0);
    S.answers.forEach((a) => tally[a.vote]++);
    const max = Math.max(0, ...tally);
    S.voteTally = tally;
    S.voteTop = max ? S.voteList.filter((t, i) => tally[i] === max) : [];
    const topNames = answerText(q);
    list.forEach((p) => {
      const a = S.answers.get(p.token);
      if (!a) return set(p, 0, false, false, 'Niet gestemd', `Meeste stemmen: ${topNames}`);
      const withCrowd = S.voteTop.includes(S.voteList[a.vote]);
      set(p, withCrowd ? 250 : 0, withCrowd, true, withCrowd ? 'Je stemde met de meesten mee!' : 'De groep dacht er anders over',
        `Meeste stemmen: ${topNames}`);
    });
  }
}

/* ---------- Teams ---------- */
function teamOf(p) { return S.teamCount && p.team != null ? { name: TEAMS[p.team][0], color: TEAMS[p.team][1], icon: TEAMS[p.team][2] } : null; }
function setupTeams() {
  S.teamCount = lobbyTeamCount();
  S.players.forEach((p) => (p.team = null));
  if (!S.teamCount) return sendAll({ type: 'team', team: null });
  if (S.settings.teampick === 1) { // own choice; whoever didn't choose fills the smallest team
    connectedPlayers().forEach((p) => (p.team = lobbyTeam(p)));
    shuffle(connectedPlayers().filter((p) => p.team == null)).forEach(joinSmallestTeam);
  } else shuffle(connectedPlayers()).forEach((p, i) => (p.team = i % S.teamCount));
  sendAll((p) => ({ type: 'team', team: teamOf(p) }));
}
function joinSmallestTeam(p) {
  if (!S.teamCount || p.team != null) return;
  const sizes = TEAMS.slice(0, S.teamCount).map((_, t) => [...S.players.values()].filter((o) => o.team === t).length);
  p.team = sizes.indexOf(Math.min(...sizes));
}
function teamScores() {
  return TEAMS.slice(0, S.teamCount).map(([name, color, icon], t) => {
    const m = [...S.players.values()].filter((p) => p.team === t);
    const sum = m.reduce((s, p) => s + p.score, 0);
    return { name, color, icon, n: m.length, score: S.settings.teamscore === 1 ? sum : m.length ? Math.round(sum / m.length) : 0 };
  }).sort((a, b) => b.score - a.score);
}
function teamsHtml() {
  if (!S.teamCount) return '';
  return `<div class="teams-row">${teamScores().map((t, i) => `<div class="tm ${i === 0 ? 'lead' : ''}" style="--tc:${t.color}">
    <span>${t.icon} Team ${t.name}</span><b>${fmt(t.score)}</b><small>${S.settings.teamscore === 1 ? 'opgeteld' : 'gem. per speler'} · ${t.n} ${t.n === 1 ? 'speler' : 'spelers'}</small></div>`).join('')}</div>`;
}

/* ---------- Final question with a (small) stake ---------- */
function wagerPayload(p) {
  const base = Math.max(p.score, 500);
  const left = Math.max(0, WAGER_MS - (performance.now() - S.wagerStart));
  return { type: 'wager', score: p.score, options: WAGER_PCTS.map((pct) => ({ pct, amount: Math.round(base * pct / 100) })), leftMs: Math.round(left), limitMs: WAGER_MS };
}
function showWager() {
  clearTimers();
  S.phase = 'wager';
  S.wagers = new Map();
  S.wagerStart = performance.now();
  renderWager();
  show('wager');
  Music.play('scores');
  sendAll(wagerPayload);
  S.tick = setInterval(() => {
    if (S.paused) return;
    const left = Math.max(0, WAGER_MS - (performance.now() - S.wagerStart));
    $('#wTimer').textContent = Math.ceil(left / 1000);
    if (left <= 0) finishWager();
  }, 200);
}
function renderWager() {
  $('#wPlayers').innerHTML = connectedPlayers().map((p) =>
    `<div class="chip ${S.wagers.has(p.token) ? 'done' : 'off'}"><span class="av">${p.avatar}</span>${esc(p.name)}${S.wagers.has(p.token) ? ' ✓' : ''}</div>`).join('');
}
function onWager(p, d) {
  if (S.phase !== 'wager' || S.wagers.has(p.token)) return;
  const pct = d.pct | 0;
  if (!WAGER_PCTS.includes(pct)) return;
  const amount = Math.round(Math.max(p.score, 500) * pct / 100);
  S.wagers.set(p.token, amount);
  sendTo(p, { type: 'locked', wager: amount });
  sfx.join();
  renderWager();
  if (connectedPlayers().every((o) => S.wagers.has(o.token))) setTimeout(() => { if (S.phase === 'wager') finishWager(); }, 700);
}
function finishWager() {
  if (S.phase !== 'wager') return;
  clearTimers();
  S.wagerDone = true;
  nextQuestion();
}

function ranking() {
  // Afvaller: survivors first, then whoever lasted longest; points break ties.
  const life = (p) => (S.elim && p.out ? p.outAt : 1e9);
  return [...S.players.values()].sort((a, b) => life(b) - life(a) || b.score - a.score || a.name.localeCompare(b.name));
}
function rankOf(p) { return ranking().indexOf(p) + 1; }

function resultPayload(p) {
  const q = S.questions[S.qi];
  return {
    type: 'result', correct: !!(p.last && p.last.correct), answered: !!(p.last && p.last.answered),
    points: p.last ? p.last.points : 0, score: p.score, rank: rankOf(p), players: S.players.size,
    streak: p.streak, correctAnswer: answerText(q), correctIdx: q.correctIdx, buzz: !!S.buzzQ,
    winner: S.buzzQ ? (S.buzz.log.find((e) => e.correct) || {}).name || '' : '',
    title: p.last && p.last.title, sub: p.last && p.last.sub, team: teamOf(p), out: !!p.out, doubled: !!(p.last && p.last.doubled),
    last: S.qi === S.questions.length - 1,
  };
}

function showScores() {
  clearTimers();
  stopClip(400);
  if (S.qi >= S.questions.length - 1 || (S.elim && alivePlayers().length <= 1 && S.players.size > 1)) return showFinal();
  S.phase = 'scores';
  $('#sbTeams').innerHTML = teamsHtml();
  const done = S.qi + 1, total = S.questions.length;
  $('#sbTitle').innerHTML = `Tussenstand na vraag ${done} van ${total}<div class="sb-prog"><i style="width:${100 * done / total}%"></i><span>🏁</span></div>`;
  const n = S.players.size;
  if (n <= 30) renderRace(); else renderColumns();
  show('scores');
  Music.play('scores');
  later(nextQuestion, n <= 30 ? 8000 : 6000);
}
// Race view: every player has a lane and runs forward by the points they just scored; then the lanes re-sort.
function renderRace() {
  const now = ranking();
  const prevScore = (p) => p.score - ((p.last && p.last.points) || 0);
  const life = (p) => (S.elim && p.out && p.outAt < S.qi ? p.outAt : 1e9);
  const before = [...now].sort((a, b) => life(b) - life(a) || prevScore(b) - prevScore(a) || a.name.localeCompare(b.name));
  const max = Math.max(1000, ...now.map((p) => Math.max(p.score, prevScore(p))));
  const pct = (v) => (88 * Math.max(0, v)) / max;
  const avail = S.teamCount ? 700 : 790, n = now.length;
  const H = Math.min(96, Math.floor(avail / n)), fs = Math.max(15, Math.min(36, Math.round(H * 0.42)));
  const sb = $('#sb');
  sb.className = 'sb race';
  sb.style.height = H * n + 'px';
  sb.style.setProperty('--lh', H + 'px'); sb.style.setProperty('--fs', fs + 'px');
  sb.innerHTML = before.map((p, i) => {
    const pts = (p.last && p.last.points) || 0, rank = now.indexOf(p), move = i - rank;
    return `<div class="lane ${rank === 0 ? 'first' : ''} ${p.out ? 'out' : ''}" data-to="${rank}" style="top:${i * H}px">
      <span class="pos">${i + 1}</span><span class="mv ${move > 0 ? 'up' : move < 0 ? 'down' : ''}">${move > 0 ? '▲' + move : move < 0 ? '▼' + -move : ''}</span>
      <span class="who">${esc(p.name)}${p.out ? ' 💀' : p.streak >= 3 ? ` <span class="streak">🔥${p.streak}</span>` : ''}</span>
      <div class="track"><i class="fill" style="width:${pct(prevScore(p))}%" data-w="${pct(p.score)}"></i>
        <span class="runner ${pct(p.score) > 62 ? 'flip' : ''}" style="left:${pct(prevScore(p))}%" data-l="${pct(p.score)}"><span class="av">${p.out ? '💀' : p.avatar}</span>
          <span class="rs">${p.score}</span>${pts ? `<span class="dl ${pts < 0 ? 'neg' : ''}">${p.last.doubled ? '🃏 ' : ''}${pts > 0 ? '+' : ''}${pts}</span>` : ''}</span></div></div>`;
  }).join('');
  void sb.offsetWidth; // start transitions from the old positions (rAF does not run in a hidden page)
  setTimeout(() => sb.querySelectorAll('.lane').forEach((l) => {
    const f = l.querySelector('.fill'), r = l.querySelector('.runner');
    f.style.width = f.dataset.w + '%'; r.style.left = r.dataset.l + '%';
  }), 250);
  setTimeout(() => sb.querySelectorAll('.lane').forEach((l) => {
    const to = +l.dataset.to;
    l.style.top = to * H + 'px';
    l.querySelector('.pos').textContent = to + 1;
    l.classList.add('moved');
  }), 2300);
}
function renderColumns() {
  const top = ranking(); // everyone; more players = more, smaller columns
  const n = top.length, cols = n <= 18 ? 2 : n <= 30 ? 3 : 4, rows = Math.ceil(n / cols);
  const sb = $('#sb');
  sb.className = 'sb multi';
  sb.style.height = '';
  sb.style.setProperty('--cols', cols); sb.style.setProperty('--rows', rows);
  sb.innerHTML = top.map((p, i) =>
    `<div class="sb-row ${i === 0 ? 'first' : ''}" style="animation-delay:${Math.min(i, 12) * 70}ms">
      <span class="pos">${i + 1}</span><span class="av">${p.out ? '💀' : p.avatar}</span>
      <span class="nm">${esc(p.name)} ${p.streak >= 3 ? `<span class="streak">🔥${p.streak}</span>` : ''}</span>
      <span class="delta ${p.last && p.last.points < 0 ? 'neg' : ''}">${p.last && p.last.points ? (p.last.points > 0 ? '+' : '') + p.last.points : ''}</span>
      <span class="sc">${p.score}</span></div>`).join('');
}
function finalPayload(p) {
  const ts = S.teamCount ? teamScores() : null, mine = teamOf(p);
  return { type: 'final', rank: rankOf(p), score: p.score, players: S.players.size, team: mine,
    teamWon: !!(ts && mine && ts[0].name === mine.name && ts[0].score !== ts[1].score) };
}

function showFinal() {
  clearTimers();
  stopClip(400);
  S.phase = 'final';
  const r = ranking();
  const order = [[1, r[1]], [0, r[0]], [2, r[2]]]; // 2nd, 1st, 3rd
  $('#podium').innerHTML = order.filter(([, p]) => p).map(([i, p]) =>
    `<div class="pod p${i + 1}"><div class="who" style="animation-delay:${[600, 1400, 200][i]}ms">
      <span class="av">${p.avatar}</span><div class="nm">${esc(p.name)}</div><div class="sc">${p.score} punten</div></div>
      <div class="block">${i + 1}</div></div>`).join('');
  const rest = r.slice(3);
  $('#rest').classList.toggle('many', rest.length > 8);
  $('#rest').style.fontSize = rest.length > 24 ? '20px' : rest.length > 8 ? '24px' : '';
  $('#rest').innerHTML = rest.map((p, i) => `<span>${i + 4}. ${esc(p.name)} (${p.score})</span>`).join(rest.length > 8 ? '' : '   ·   ');
  const ts = S.teamCount ? teamScores() : null;
  $('#finalTitle').textContent = ts ? (ts[0].score === ts[1].score ? 'Gelijkspel tussen de teams!' : `${ts[0].icon} Team ${ts[0].name} wint!`) : 'En de winnaar is…';
  $('#finalTeams').innerHTML = ts ? teamsHtml() : '';
  show('final');
  sfx.win();
  setTimeout(() => { if (S.phase === 'final') Music.play('final'); }, 1100);
  confetti();
  sendAll((p) => finalPayload(p));
}

function confetti() {
  const colors = ['#c4394a', '#2b6f9e', '#cf9a1f', '#2a9461', '#ffffff', '#e8a23c'];
  for (let i = 0; i < 120; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 1920 + 'px';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    c.style.animationDelay = Math.random() * 1.5 + 's';
    $('#final').appendChild(c);
    setTimeout(() => c.remove(), 7000);
  }
}

/* ---------- Remote control (D-pad) ---------- */
function onOk() {
  if (S.paused) return resumeGame();
  switch (S.phase) {
    case 'lobby':
      if (S.picker) pickerOk();
      else if (S.focus === START) startGame();
      else if (['ncat', 'cat', 'market'].includes(settingDefs()[S.focus][0])) openPicker();
      else openOptPicker(S.focus);
      break;
    case 'error': startGame(); break;
    case 'question': reveal(); break; // host can close the round early
    case 'wager': finishWager(); break;
    case 'reveal': showScores(); break;
    case 'scores': nextQuestion(); break;
    case 'final': toLobby(); break;
  }
}

addEventListener('keydown', (e) => {
  const k = e.key, code = e.keyCode;
  const isOk = k === 'Enter' || k === ' ' || code === 13 || code === 23;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k) || isOk) e.preventDefault();
  if (isOk) { if (!e.repeat) onOk(); return; }
  const playPause = k === 'MediaPlayPause' || k === 'MediaPause' || k === 'MediaPlay' || code === 85 || code === 179 || code === 126 || code === 127;
  if (S.phase !== 'lobby') {
    if (!e.repeat && (playPause || k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); if (S.paused) resumeGame(); else pauseGame(); }
    return;
  }
  if (S.picker) {
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k];
    if (d) pickerMove(...d);
    return;
  }
  if (k === 'ArrowUp') { S.focus = (S.focus + START) % (START + 1); renderSettings(); }
  else if (k === 'ArrowDown') { S.focus = (S.focus + 1) % (START + 1); renderSettings(); }
  else if ((k === 'ArrowLeft' || k === 'ArrowRight') && S.focus < START) {
    // ◀▶ hop between the two columns (same row); values change with OK.
    const half = Math.ceil(START / 2), i = S.focus;
    const to = k === 'ArrowRight' ? (i < half ? i + half : i) : (i >= half ? i - half : i);
    if (to < START && to !== i) { S.focus = to; renderSettings(); }
  }
});

// Mouse/touch support for testing in a desktop browser.
$('#picker').addEventListener('click', (e) => {
  const t = e.target.closest('.pk-tile'); if (!t || !S.picker) return;
  S.picker.focus = t.dataset.k; pickerOk();
});
$('#settings').addEventListener('click', (e) => {
  const row = e.target.closest('.row'); if (!row) return;
  S.focus = +row.dataset.i; onOk();
});

/* Called by the Android app when Back is pressed. Return true if handled. */
window.tvBack = function () {
  if (S.picker) { closePicker(false); return true; }
  if (S.phase === 'lobby') return false;
  if (S.phase === 'error' || S.phase === 'final') { toLobby(); return true; }
  if (S.backArmed) { S.backArmed = false; toLobby(); return true; }
  S.backArmed = true;
  toast('Druk nogmaals op Terug om het spel te stoppen');
  setTimeout(() => { S.backArmed = false; }, 3000);
  return true;
};
// In a desktop browser, Escape acts as Back. Inside the app, Android's Back key calls tvBack() directly.
if (!/[?&]app=1/.test(location.search)) addEventListener('keydown', (e) => { if (e.key === 'Escape') window.tvBack(); });

/* ---------- Boot ---------- */
if (S.settings.src === 2) loadMarket();
setTimeout(() => $('#splash').classList.add('gone'), 3200); // splash screen, then the lobby
fit();
if (S.settings.musicV !== 2) { if (S.settings.music === 2) S.settings.music = 3; S.settings.musicV = 2; } // old list: 2 was 'Uit'
Music.setVolume(MUSIC[S.settings.music] ? MUSIC[S.settings.music][1] : 0.5);
fetch('/api/config').then((r) => r.json()).then((c) => { S.publicUrl = c.publicUrl; renderJoinInfo(); }).catch(() => {});
connect();
toLobby();
