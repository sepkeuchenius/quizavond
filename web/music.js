/* Quizavond background music: small original loops synthesised with Web Audio, no audio files.
 *
 *   Music.play('lobby' | 'question' | 'scores' | 'final')   crossfades to that loop (no-op if already playing)
 *   Music.stop()                                              fades out
 *   Music.hurry(true)                                         more drive for the last seconds of a question
 *   Music.setVolume(0..1)                                     0 stops scheduling entirely; the wanted track resumes later
 *
 * Tracks are 16 steps per bar. Each track's play() is called for every 16th note, a little ahead of time.
 */
(function () {
  let actx = null;
  function getAudio() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    return actx;
  }
  window.getAudio = getAudio;

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let noiseBuf = null;
  function noise(c) {
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource(); s.buffer = noiseBuf; return s;
  }

  /* ---------- Instruments (dest = the track's gain node) ---------- */
  function tone(dest, t, midi, dur, vol, o = {}) {
    const c = dest.context;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'triangle';
    osc.frequency.value = mtof(midi);
    if (o.detune) osc.detune.value = o.detune;
    let node = osc;
    if (o.cutoff) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.cutoff; f.Q.value = o.q || 0.7;
      osc.connect(f); node = f;
    }
    const a = o.attack || 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.02));
    node.connect(g).connect(dest);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  const bassNote = (root) => (root - 12 < 33 ? root : root - 12);
  function bass(dest, t, midi, dur, vol = 0.13, cutoff = 700) {
    tone(dest, t, midi, dur, vol, { type: 'sawtooth', cutoff, q: 2 });
    tone(dest, t, midi, dur, vol * 0.8, { type: 'sine' });
  }
  function pad(dest, t, notes, dur, vol = 0.022, cutoff = 1100) {
    notes.forEach((n) => {
      tone(dest, t, n, dur, vol, { type: 'sawtooth', detune: -7, cutoff, attack: 0.25 });
      tone(dest, t, n, dur, vol, { type: 'sawtooth', detune: 7, cutoff, attack: 0.25 });
    });
  }
  const pluck = (dest, t, midi, dur, vol = 0.04, cutoff = 2200, type = 'square') =>
    tone(dest, t, midi, dur, vol, { type, cutoff });
  function lead(dest, t, midi, dur, vol = 0.05) {
    tone(dest, t, midi, dur, vol, { type: 'triangle', attack: 0.01 });
    tone(dest, t, midi + 12, dur, vol * 0.25, { type: 'sine', attack: 0.01 });
  }
  function kick(dest, t, vol = 0.45) {
    const c = dest.context, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(dest); o.start(t); o.stop(t + 0.32);
  }
  function hat(dest, t, vol = 0.04, len = 0.04) {
    const c = dest.context, s = noise(c), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
  }
  function clap(dest, t, vol = 0.12) {
    const c = dest.context, s = noise(c), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.9;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + 0.18);
  }
  function melody(dest, t, d, s, phrase, voice) {
    phrase.forEach(([at, note, len]) => { if (at === s) voice(dest, t, note, len * d * 0.95); });
  }

  /* ---------- Tracks ---------- */
  const TRACKS = {
    // Laid-back groove in D while people join.
    lobby: {
      bpm: 100,
      chords: [[50, [0, 4, 7, 11]], [47, [0, 3, 7, 10]], [43, [0, 4, 7, 11]], [45, [0, 4, 7, 14]]],
      tune: [
        [[0, 81, 3], [4, 78, 2], [6, 76, 2], [8, 78, 6]],
        [[0, 74, 3], [4, 76, 2], [6, 78, 4], [12, 81, 4]],
        [[0, 83, 3], [4, 81, 2], [6, 78, 2], [8, 79, 4], [12, 78, 2], [14, 76, 2]],
        [[0, 76, 6], [8, 73, 2], [10, 76, 2], [12, 69, 4]],
      ],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s === 0 || s === 8) kick(dest, t, 0.3);
        if (s === 4 || s === 12) clap(dest, t, 0.07);
        if (s % 4 === 2) hat(dest, t, 0.035);
        const b = bassNote(root);
        if (s === 0) bass(dest, t, b, d * 3, 0.11, 500);
        if (s === 6) bass(dest, t, b, d * 2, 0.09, 500);
        if (s === 10) bass(dest, t, b + 7, d * 2, 0.09, 500);
        if (s === 14) bass(dest, t, b + 12, d * 2, 0.08, 500);
        if (s === 0) pad(dest, t, iv.map((i) => root + 12 + i), d * 16, 0.016, 900);
        if (s % 2 === 0) pluck(dest, t, root + 24 + iv[[0, 1, 2, 3, 2, 1, 0, 1][s / 2] % iv.length], d * 1.6, 0.03, 1800, 'triangle');
        if (Math.floor(bar / 4) % 2 === 1) melody(dest, t, d, s, this.tune[bar % 4], lead);
      },
    },
    // Driving A-minor pulse while the question is open. hurry: busier hats, brighter arp.
    question: {
      bpm: 124,
      chords: [[45, [0, 3, 7]], [41, [0, 4, 7]], [43, [0, 4, 7]], [40, [0, 4, 7]]],
      play(dest, t, d, s, bar, [root, iv], hurry) {
        if (s % 4 === 0) kick(dest, t, 0.38);
        if (s === 4 || s === 12) clap(dest, t, 0.09);
        if (hurry ? true : s % 2 === 1) hat(dest, t, hurry ? 0.045 : 0.03);
        const b = bassNote(root);
        if (s % 2 === 0) bass(dest, t, s % 4 === 0 ? b : b + 12, d * 1.5, 0.1, hurry ? 1100 : 650);
        const arp = [0, 1, 2, 1];
        pluck(dest, t, root + 24 + (hurry ? 12 : 0) + iv[arp[s % 4]], d * 0.9, hurry ? 0.03 : 0.025, hurry ? 3200 : 1700);
        if (s === 0) pad(dest, t, iv.map((i) => root + 12 + i), d * 16, 0.012, 800);
      },
    },
    // Bouncy F-major tune for the scoreboard.
    scores: {
      bpm: 112,
      chords: [[41, [0, 4, 7]], [38, [0, 3, 7]], [46, [0, 4, 7]], [48, [0, 4, 7, 10]]],
      tune: [
        [[0, 81, 2], [2, 84, 2], [4, 81, 2], [6, 79, 2], [8, 77, 4]],
        [[0, 81, 2], [2, 86, 2], [4, 84, 2], [6, 81, 2], [8, 77, 4]],
        [[0, 82, 2], [2, 81, 2], [4, 79, 2], [6, 77, 2], [8, 79, 4], [12, 81, 4]],
        [[0, 79, 4], [4, 76, 4], [8, 79, 8]],
      ],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s === 0 || s === 8) kick(dest, t, 0.38);
        if (s === 11) kick(dest, t, 0.2);
        if (s === 4 || s === 12) clap(dest, t, 0.1);
        if (s % 2 === 0) hat(dest, t, s % 4 === 2 ? 0.05 : 0.025);
        const b = bassNote(root);
        const line = { 0: 0, 3: 0, 6: 12, 8: 7, 11: 0, 14: 7 };
        if (s in line) bass(dest, t, b + line[s], d * (s === 0 || s === 8 ? 2.5 : 1.2), 0.1, 800);
        if (s % 4 === 2) iv.slice(0, 3).forEach((i) => pluck(dest, t, root + 24 + i, d * 0.8, 0.022, 2400, 'triangle'));
        melody(dest, t, d, s, this.tune[bar % 4], lead);
      },
    },
    // Celebration in C for the podium.
    final: {
      bpm: 120,
      chords: [[48, [0, 4, 7]], [43, [0, 4, 7]], [45, [0, 3, 7]], [41, [0, 4, 7]]],
      tune: [
        [[0, 72, 2], [2, 76, 2], [4, 79, 2], [6, 84, 6], [12, 79, 2], [14, 84, 2]],
        [[0, 86, 4], [4, 83, 2], [6, 79, 6], [12, 83, 2], [14, 86, 2]],
        [[0, 84, 4], [4, 81, 2], [6, 76, 6], [12, 79, 2], [14, 81, 2]],
        [[0, 77, 4], [4, 81, 2], [6, 84, 4], [10, 86, 2], [12, 84, 4]],
      ],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s % 4 === 0) kick(dest, t, 0.4);
        if (s === 4 || s === 12) clap(dest, t, 0.11);
        if (s % 4 === 2) hat(dest, t, 0.06, 0.12);
        const b = bassNote(root);
        if (s % 2 === 0) bass(dest, t, s % 4 === 0 ? b : b + 12, d * 1.5, 0.1, 900);
        if (s === 0) pad(dest, t, iv.map((i) => root + 12 + i), d * 16, 0.02, 1400);
        if (s === 0 || s === 3 || s === 6) iv.forEach((i) => pluck(dest, t, root + 24 + i, d * 1.2, 0.02, 2600, 'sawtooth'));
        melody(dest, t, d, s, this.tune[bar % 4], (dd, tt, n, len) => lead(dd, tt, n, len, 0.06));
      },
    },
  };

  /* ---------- Scheduler ---------- */
  let bus = null, cur = null, want = null, timer = null, nextT = 0, step = 0, hurry = false, volume = 0.5;

  function out() {
    const c = getAudio();
    if (!bus) {
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4;
      comp.connect(c.destination);
      bus = c.createGain(); bus.gain.value = volume; bus.connect(comp);
    }
    return bus;
  }
  function fadeOut(track, secs = 0.4) {
    if (!track) return;
    const g = track.dest.gain, now = getAudio().currentTime;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + secs);
    setTimeout(() => track.dest.disconnect(), (secs + 0.5) * 1000);
  }
  function tick() {
    if (!cur) return;
    const c = getAudio(), d = 60 / cur.bpm / 4;
    while (nextT < c.currentTime + 0.2) {
      const bar = Math.floor(step / 16);
      try { cur.play(cur.dest, nextT, d, step % 16, bar, cur.chords[bar % cur.chords.length], hurry); } catch {}
      nextT += d; step++;
    }
  }

  const Music = {
    play(name) {
      want = name;
      if (cur && cur.name === name) return;
      if (!volume) return;
      let c;
      try { c = getAudio(); } catch { return; }
      if (c.state === 'suspended') c.resume().catch(() => {});
      fadeOut(cur, 0.5);
      const dest = c.createGain();
      dest.gain.setValueAtTime(0, c.currentTime);
      dest.gain.linearRampToValueAtTime(1, c.currentTime + 0.3);
      dest.connect(out());
      cur = Object.assign({ name, dest }, TRACKS[name]);
      nextT = c.currentTime + 0.06; step = 0; hurry = false;
      if (!timer) timer = setInterval(tick, 25);
      tick();
    },
    stop(secs = 0.4) {
      want = null;
      fadeOut(cur, secs); cur = null;
      clearInterval(timer); timer = null;
    },
    hurry(on) { hurry = !!on; },
    setVolume(v) {
      volume = v;
      if (bus) bus.gain.setTargetAtTime(v, getAudio().currentTime, 0.1);
      if (!v && cur) { const w = want; Music.stop(0.2); want = w; }
      else if (v && !cur && want) Music.play(want);
    },
  };
  window.Music = Music;

  // Browsers keep audio suspended until a key press; the TV app allows it straight away.
  const unlock = () => { if (actx && actx.state === 'suspended') actx.resume().catch(() => {}); };
  addEventListener('keydown', unlock, true);
  addEventListener('pointerdown', unlock, true);
  // Silence when the app goes to the background (Home button), pick up again when it returns.
  document.addEventListener('visibilitychange', () => {
    if (!actx) return;
    if (document.hidden) actx.suspend().catch(() => {}); else actx.resume().catch(() => {});
  });
})();
