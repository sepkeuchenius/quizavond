'use strict';
/* QueGenius – phone controller. Served by the TV app over your home Wi-Fi. */

const $ = (s) => document.querySelector(s);
const SHAPES = [
  '<svg viewBox="0 0 64 64"><path d="M32 6 60 56H4z" fill="#fff"/></svg>',
  '<svg viewBox="0 0 64 64"><path d="M32 4 60 32 32 60 4 32z" fill="#fff"/></svg>',
  '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="#fff"/></svg>',
  '<svg viewBox="0 0 64 64"><rect x="7" y="7" width="50" height="50" rx="4" fill="#fff"/></svg>',
];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
let token = store.get('qa_token');
if (!token) { token = Date.now().toString(36) + Math.random().toString(36).slice(2, 10); store.set('qa_token', token); }

let myName = store.get('qa_name') || '';
const codeFromPath = (location.pathname.match(/^\/([A-Za-z]{4})\/?$/) || [])[1];
let room = codeFromPath ? codeFromPath.toUpperCase() : '';
let roomOk = false;     // server confirmed the room exists
let joined = false;      // has the TV accepted us this session?
let wantJoin = false;    // has the user pressed "Meedoen"?
let qIdx = 0;
let barRaf = 0;
let score = 0;
let myAvatar = '';
document.querySelectorAll('.me').forEach((m) => m.insertAdjacentHTML('beforeend', '<span class="tm"></span>'));

$('#name').value = myName;
$('#code').value = room;
$('#code').style.display = room ? 'none' : '';
$('#code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });

function show(id) {
  $('#paused').classList.remove('on'); // a new screen means the game moved on (a 'paused' message follows if it is still paused)
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('on', el.id === id));
  updateChat();
}
function setMe(name, avatar) {
  document.querySelectorAll('.me .nm').forEach((e) => (e.textContent = name));
  document.querySelectorAll('.me .av').forEach((e) => (e.textContent = avatar));
  $('#waitAv').textContent = avatar;
  myAvatar = avatar;
}
function setScore(s) {
  score = s;
  document.querySelectorAll('.topbar .score').forEach((e) => (e.textContent = s ? `${s} pt` : ''));
}
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

/* ---------- Connection ---------- */
let ws, retry = 0, stopped = false, connT = 0;
// One reconnect timer at a time, so several failure paths can't start parallel retry loops.
function connectSoon(ms) { clearTimeout(connT); connT = setTimeout(connect, ms); }
function overlay(on, title, sub) {
  $('#offline').classList.toggle('on', on);
  if (title) $('#offTitle').textContent = title;
  if (sub) $('#offSub').textContent = sub;
}
function connect() {
  clearTimeout(connT);
  if (!room) return;
  if (ws && ws.readyState <= 1) { const old = ws; ws = null; old.onclose = null; try { old.close(); } catch {} }
  stopped = false;
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=player&room=${room}`);
  ws = sock;
  sock.onmessage = (ev) => { lastSeen = Date.now(); let m; try { m = JSON.parse(ev.data); } catch { return; } handle(m); };
  sock.onopen = () => { lastSeen = Date.now(); };
  sock.onclose = () => {
    if (ws !== sock || stopped) return;
    if (wantJoin) overlay(true, 'Verbinding kwijt…', 'We proberen het opnieuw.');
    connectSoon(Math.min(4000, 500 * 2 ** retry++));
  };
}
let noRoomTries = 0;
function noRoom() {
  // We were in this game: the TV or server is probably restarting. Keep trying for a couple of minutes.
  if (store.get('qa_joined') === room && wantJoin && noRoomTries++ < 40) {
    overlay(true, 'Wachten op de tv…', 'Het spel is even weg. We proberen opnieuw te verbinden.');
    if (ws) { ws.onclose = null; ws = null; }
    connectSoon(3000);
    return;
  }
  noRoomTries = 0;
  stopped = true; roomOk = false; wantJoin = false; joined = false;
  overlay(false);
  $('#code').style.display = '';
  $('#code').value = '';
  $('#joinErr').textContent = room ? `Geen spel gevonden met code ${room}. Kijk op de tv.` : '';
  room = '';
  history.replaceState(null, '', '/');
  show('join');
}
function send(d) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(d)); }
function sendJoin() { send({ type: 'join', name: myName, token }); }
// A socket can look open but be dead (phone slept, Wi-Fi switched). The server answers pings, so silence = reconnect.
let lastSeen = Date.now();
function forceReconnect() {
  const s = ws; ws = null;
  if (s) { s.onclose = null; try { s.close(); } catch {} }
  connect();
}
function checkAlive() {
  if (!room || stopped) return;
  if (!ws || ws.readyState > 1) return connect();
  if (ws.readyState === 1 && Date.now() - lastSeen > 25000) forceReconnect();
}
setInterval(() => { send({ type: 'ping' }); checkAlive(); }, 8000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  send({ type: 'ping' });
  if (ws && ws.readyState === 1 && Date.now() - lastSeen > 12000) forceReconnect(); else checkAlive();
});
addEventListener('online', checkAlive);

$('#joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const n = $('#name').value.replace(/\s+/g, ' ').trim();
  if (!n) { $('#joinErr').textContent = 'Vul eerst een naam in'; return; }
  const c = $('#code').value.trim().toUpperCase();
  if (!room && !/^[A-Z]{4}$/.test(c)) { $('#joinErr').textContent = 'Vul de code van 4 letters in die op de tv staat'; return; }
  myName = n.slice(0, 16);
  store.set('qa_name', myName);
  wantJoin = true;
  $('#joinErr').textContent = '';
  $('#name').blur();
  if (!room) { room = c; history.replaceState(null, '', '/' + room); }
  if (roomOk && ws && ws.readyState === 1) sendJoin();
  else { overlay(true, 'Verbinden…', 'Even geduld.'); if (!ws || ws.readyState > 1 || stopped) connect(); }
});

/* ---------- Messages ---------- */
function handle(m) {
  if (m.t === 'hello') {
    retry = 0; roomOk = true; noRoomTries = 0;
    if (m.tv) overlay(false); else if (wantJoin) overlay(true, 'Wachten op de tv…', 'Staat QueGenius open op de tv?');
    if (wantJoin) sendJoin();
    return;
  }
  if (m.t === 'noroom') return noRoom();
  if (m.t === 'full') { stopped = true; overlay(false); $('#joinErr').textContent = 'Dit spel zit vol.'; show('join'); return; }
  if (m.t === 'tvgone') { if (wantJoin) overlay(true, 'Wachten op de tv…', 'De tv is even weg. Zodra hij terug is ga je verder.'); return; }
  if (m.t === 'tvreset') { overlay(false); joined = false; if (wantJoin) sendJoin(); return; }
  switch (m.type) {
    case 'joined':
      store.set('qa_joined', room); noRoomTries = 0;
      joined = true; overlay(false); myName = m.name; setMe(m.name, m.avatar); buzz(30);
      break;
    case 'lobby':
      if (!joined) return;
      setScore(0);
      $('#waitTitle').textContent = 'Je doet mee!';
      $('#waitSub').textContent = m.teamPick ? (m.myTeam == null ? 'Kies je team:' : 'Gekozen! Wisselen mag nog tot de start.') : 'Kijk naar de tv. De quiz begint zo.';
      renderTeamPick(m);
      show('wait');
      break;
    case 'get-ready':
      $('#waitTitle').textContent = m.out ? '💀 Je ligt eruit' : `Vraag ${m.idx} van ${m.total}`;
      $('#waitSub').textContent = m.out ? 'Kijk mee hoe de rest het doet…'
        : m.buzz ? '🔔 Buzzervraag! Houd je vinger klaar…'
        : m.jokers ? `🎲 Je hebt nog ${m.jokers} ${m.jokers === 1 ? 'joker' : 'jokers'}. Durf je straks dubbel of niks?`
        : m.alive ? `💀 Afvaller: nog ${m.alive} over. Fout = eruit!` : 'Lees de vraag op de tv…';
      show('wait');
      break;
    case 'question': closeChat(); return showQuestion(m);
    case 'buzzer': closeChat(); return showBuzzer(m);
    case 'wager': closeChat(); return showBet(m);
    case 'team': return setTeam(m.team);
    case 'doubled': return setDouble(true, m.jokers);
    case 'paused': cancelAnimationFrame(barRaf); $('#paused').classList.add('on'); closeChat(); return;
    case 'resumed':
      $('#paused').classList.remove('on');
      if (m.leftMs != null && lastBar) runBar(lastBar.el, m.leftMs, lastBar.limitMs);
      return;
    case 'your-turn': closeChat(); buzz([60, 40, 60]); return showQuestion(m, true);
    case 'locked': return showLocked(m);
    case 'result': return showResult(m);
    case 'final': return showFinal(m);
  }
}

// Lobby: pick your own team when the host chose "Zelf kiezen".
function renderTeamPick(m) {
  const el = $('#teamPick');
  el.innerHTML = '';
  (m.teamPick || []).forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'tp' + (m.myTeam === i ? ' on' : '');
    b.style.setProperty('--tc', t.color);
    b.textContent = `${t.icon} Team ${t.name}`;
    b.addEventListener('click', () => { send({ type: 'team-pick', team: i }); buzz(20); });
    el.appendChild(b);
  });
  setTeam(m.myTeam != null && m.teamPick ? m.teamPick[m.myTeam] : null);
}
function setTeam(t) {
  document.querySelectorAll('.me .tm').forEach((e) => { e.textContent = t ? `${t.icon} ${t.name}` : ''; e.style.setProperty('--tc', t ? t.color : 'transparent'); });
}
function answered(d) {
  send(Object.assign({ type: 'answer', idx: qIdx }, d));
  buzz(20);
  cancelAnimationFrame(barRaf);
  show('locked');
}
function buildEstimate(grid, m) {
  grid.className = 'grid kp';
  grid.innerHTML = `<div class="kp-disp"><span id="kpVal">0</span><small>${m.unit ? esc(m.unit) : ''}</small></div><div class="kp-keys">${
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'].map((k) => `<button class="key ${k === '✓' ? 'ok' : ''}" data-k="${k}">${k}</button>`).join('')}</div>`;
  let val = '';
  const disp = grid.querySelector('#kpVal'), ok = grid.querySelector('.key.ok');
  const render = () => { disp.textContent = val ? (m.unit ? Number(val).toLocaleString('nl-NL') : val) : '0'; ok.disabled = !val; };
  render();
  grid.querySelector('.kp-keys').addEventListener('click', (e) => {
    const k = e.target.closest('.key'); if (!k) return;
    const key = k.dataset.k;
    if (key === '⌫') val = val.slice(0, -1);
    else if (key === '✓') { if (val) answered({ value: Number(val) }); return; }
    else if (val.length < 10) val = (val + key).replace(/^0+(?=\d)/, '');
    buzz(8); render();
  });
}
function buildOrder(grid, m) {
  grid.className = 'grid list';
  const picked = [];
  grid.innerHTML = m.items.map((it, i) => `<button class="row-btn" data-i="${i}"><span class="num"></span><span>${esc(it)}</span></button>`).join('') +
    '<button class="primary done-btn" disabled>Klaar ✓</button>';
  const rows = [...grid.querySelectorAll('.row-btn')], done = grid.querySelector('.done-btn');
  const render = () => {
    rows.forEach((r, i) => { const n = picked.indexOf(i); r.classList.toggle('set', n >= 0); r.querySelector('.num').textContent = n >= 0 ? n + 1 : ''; });
    done.disabled = picked.length !== rows.length;
  };
  rows.forEach((r, i) => r.addEventListener('click', () => {
    const n = picked.indexOf(i);
    if (n >= 0) picked.splice(n, 1); else picked.push(i);
    buzz(10); render();
  }));
  done.addEventListener('click', () => { if (picked.length === rows.length) answered({ order: picked.slice() }); });
  render();
}
function buildVote(grid, m) {
  grid.className = 'grid list';
  grid.innerHTML = m.players.filter((p) => !p.me).map((p) =>
    `<button class="row-btn" data-i="${p.i}"><span class="av">${p.avatar}</span><span>${esc(p.name)}</span></button>`).join('');
  grid.querySelectorAll('.row-btn').forEach((b) => b.addEventListener('click', () => answered({ vote: +b.dataset.i }), { once: true }));
}
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function showBet(m) {
  $('#betList').innerHTML = m.options.map((o) => `<button class="row-btn" data-p="${o.pct}"><span>${
    { 0: 'Niets', 25: 'Een kwart', 50: 'De helft', 100: 'Alles!' }[o.pct]}</span><span class="amt">${o.amount} pt</span></button>`).join('');
  $('#betList').querySelectorAll('.row-btn').forEach((b) => b.addEventListener('click', () => {
    send({ type: 'wager', pct: +b.dataset.p }); buzz(30); cancelAnimationFrame(barRaf);
  }, { once: true }));
  runBar($('#betBar'), m.leftMs, m.limitMs);
  show('bet');
}

function showQuestion(m, myTurn) {
  qIdx = m.idx;
  $('#question').classList.toggle('myturn', !!myTurn);
  $('#qHead').textContent = myTurn ? 'Jij mag! Kies snel 👇' : `Vraag ${m.idx}/${m.total}`;
  $('#qText').textContent = m.question;
  const grid = $('#grid');
  grid.innerHTML = '';
  if (m.kind === 'estimate') buildEstimate(grid, m);
  else if (m.kind === 'order') buildOrder(grid, m);
  else if (m.kind === 'vote') buildVote(grid, m);
  else grid.className = 'grid' + (m.answers.length === 2 ? ' two' : '');
  if (!m.kind || m.kind === 'multiple') 
  m.answers.forEach((a, i) => {
    const b = document.createElement('button');
    b.className = `btn b${i}`;
    b.innerHTML = SHAPES[i] + '<span></span>';
    b.querySelector('span').textContent = a;
    if (m.removed && m.removed.includes(i)) b.classList.add('gone');
    b.addEventListener('click', () => {
      send({ type: 'answer', idx: qIdx, choice: i });
      buzz(20);
      cancelAnimationFrame(barRaf);
      show('locked');
    }, { once: true });
    grid.appendChild(b);
  });
  const canDouble = m.jokers != null && (m.jokers > 0 || m.doubled);
  $('#dbl').style.display = canDouble ? '' : 'none';
  if (canDouble) setDouble(!!m.doubled, m.jokers);
  runBar($('#tbar'), m.leftMs, m.limitMs);
  show('question');
}
// "Dubbel of niks" joker: one tap before answering doubles the points, or costs 500 when wrong.
function setDouble(on, left) {
  const b = $('#dbl');
  b.classList.toggle('on', on);
  b.disabled = on;
  b.innerHTML = on ? '🎲 <b>Dubbel of niks staat aan!</b><small>Goed = dubbele punten · fout = −500</small>'
    : `🎲 <b>Dubbel of niks?</b><small>Tik vóór je antwoordt · nog ${left} ${left === 1 ? 'joker' : 'jokers'}</small>`;
  if (on) buzz([30, 40, 30]);
}
$('#dbl').addEventListener('click', () => { if (!$('#dbl').classList.contains('on')) send({ type: 'double', idx: qIdx }); });

let lastBar = null; // { el, limitMs } of the countdown bar on screen, so a resume can restart it
function runBar(el, leftMs, limitMs, paused) {
  lastBar = { el, limitMs };
  cancelAnimationFrame(barRaf);
  const end = performance.now() + leftMs;
  const step = () => {
    const left = paused ? leftMs : Math.max(0, end - performance.now());
    el.style.width = (100 * left / limitMs) + '%';
    if (!paused && left > 0) barRaf = requestAnimationFrame(step);
  };
  step();
}
function showBuzzer(m) {
  qIdx = m.idx;
  $('#bzHead').textContent = `Vraag ${m.idx}/${m.total}`;
  $('#bzText').textContent = m.question;
  const btn = $('#bzBtn');
  btn.disabled = m.out || !!m.busy;
  btn.textContent = m.out ? 'Je bent af' : m.busy ? `${m.busy.avatar} ${m.busy.name}` : 'DRUK!';
  $('#bzNote').textContent = m.out ? 'Fout gegokt. Volgende vraag mag je weer.' : m.busy ? `${m.busy.name} mag antwoorden…` : 'Weet je het? Druk als eerste!';
  runBar($('#bzBar'), m.leftMs, m.limitMs, m.paused);
  show('buzz');
}
$('#bzBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const btn = $('#bzBtn');
  if (btn.disabled) return;
  send({ type: 'buzz', idx: qIdx });
  buzz(40);
  btn.disabled = true; btn.textContent = '…';
});

function showLocked(m) {
  cancelAnimationFrame(barRaf);
  const t = { right: ['Antwoord verstuurd', 'Kijk op de tv…'], wrong: [`Fout! −${m.penalty}`, 'Je bent af voor deze vraag.'], slow: [`Te laat! −${m.penalty}`, 'Je bent af voor deze vraag.'] }[m.buzz]
    || (m.title ? [m.title, m.sub || ''] : m.wager != null ? [`Inzet: ${m.wager} pt`, 'Wacht op de laatste vraag…'] : ['Antwoord verstuurd', 'Even wachten op de rest…']);
  $('#lockTitle').textContent = t[0];
  $('#lockSub').textContent = t[1];
  if (m.buzz === 'wrong' || m.buzz === 'slow') buzz(300);
  show('locked');
}

function showResult(m) {
  cancelAnimationFrame(barRaf);
  setScore(m.score);
  const el = $('#result');
  const plus = !m.correct && m.points > 0; // e.g. second-best estimate: not right, but points
  el.className = 'screen center ' + (m.correct || plus ? 'good' : m.answered ? 'bad' : 'none');
  $('#resIcon').textContent = m.correct ? '✓' : plus ? '👍' : m.answered ? '✗' : '⏰';
  $('#resTitle').textContent = m.correct ? (m.streak >= 3 ? `Goed! 🔥 ${m.streak} op rij` : 'Goed!') : m.answered ? 'Helaas, fout'
    : m.buzz ? (m.winner ? `${m.winner} was je voor` : 'Niet gebuzzd') : 'Te laat!';
  $('#resPoints').textContent = m.points < 0 ? `${m.points}` : `+${m.points}`;
  if (m.title) $('#resTitle').textContent = m.title;
  $('#resAnswer').textContent = m.sub != null ? m.sub : m.correct ? '' : `Het juiste antwoord was: ${m.correctAnswer}`;
  $('#resRank').textContent = `Je staat ${m.rank}e van ${m.players} · ${m.score} punten`;
  buzz(m.correct ? [40, 60, 40] : 200);
  show('result');
}

function showFinal(m) {
  setScore(m.score);
  $('#finTrophy').textContent = ['🏆', '🥈', '🥉'][m.rank - 1] || '🎉';
  $('#finTitle').textContent = m.rank === 1 ? 'Je hebt gewonnen!' : `Je bent ${m.rank}e geworden`;
  $('#finSub').textContent = `${m.score} punten · ${m.players} spelers. Wacht op een nieuw spel op de tv.`;
  if (m.team) $('#finSub').textContent = (m.teamWon ? `${m.team.icon} Team ${m.team.name} heeft gewonnen! ` : `${m.team.icon} Team ${m.team.name} heeft niet gewonnen. `) + $('#finSub').textContent;
  buzz(m.rank === 1 ? [60, 80, 60, 80, 200] : 80);
  show('final');
}

/* ---------- Chat: short messages that float across the TV ---------- */
let lastChat = 0, noteT;
function chatAllowed() {
  return joined && !$('#join').classList.contains('on') && !$('#question').classList.contains('on') && !$('#buzz').classList.contains('on');
}
function updateChat() {
  const ok = chatAllowed();
  if (!ok) closeChat();
  $('#chatBtn').classList.toggle('on', ok && !$('#chatSheet').classList.contains('on'));
}
function openChat() {
  $('#chatSheet').classList.add('on');
  $('#chatBtn').classList.remove('on');
  $('#chatNote').textContent = '';
  setTimeout(() => $('#chatInput').focus(), 60);
}
function closeChat() {
  const sheet = $('#chatSheet');
  if (!sheet.classList.contains('on')) return;
  sheet.classList.remove('on');
  $('#chatInput').blur();
  if (chatAllowed()) $('#chatBtn').classList.add('on');
}
function note(t) { $('#chatNote').textContent = t; clearTimeout(noteT); noteT = setTimeout(() => ($('#chatNote').textContent = ''), 1800); }
function sendChat(text) {
  text = String(text).replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) return false;
  if (Date.now() - lastChat < 1200) { note('Even rustig aan…'); return false; }
  if (!ws || ws.readyState !== 1) { note('Geen verbinding'); return false; }
  send({ type: 'chat', text });
  lastChat = Date.now();
  buzz(15);
  note('Staat op de tv ✓');
  return true;
}
$('#chatBtn').addEventListener('click', openChat);
$('#chatClose').addEventListener('click', closeChat);
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (sendChat($('#chatInput').value)) $('#chatInput').value = '';
});
$('#quick').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) sendChat(b.textContent); });

// Reopened or reloaded the page of a game we were in: join again straight away.
if (room && myName && store.get('qa_joined') === room) { wantJoin = true; overlay(true, 'Verbinden…', 'Even geduld.'); }
connect();
