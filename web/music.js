/* QueGenius background music: calm original loops synthesised with Web Audio, no audio files.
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

  /* ---------- Calm instruments ---------- */
  // Soft electric piano: sine body + a quiet triangle overtone through a lowpass, slow decay.
  function keys(dest, t, midi, dur, vol = 0.035) {
    tone(dest, t, midi, dur * 1.6, vol, { type: 'sine', attack: 0.012 });
    tone(dest, t, midi + 12, dur * 0.8, vol * 0.18, { type: 'triangle', attack: 0.012, cutoff: 1600 });
  }
  const chord = (dest, t, root, iv, dur, vol) => iv.forEach((i, k) => keys(dest, t + k * 0.012, root + 12 + i, dur, vol)); // tiny strum
  const softBass = (dest, t, midi, dur, vol = 0.09) => tone(dest, t, midi, dur, vol, { type: 'sine', attack: 0.02 });
  const shaker = (dest, t, vol = 0.012) => hat(dest, t, vol, 0.05);
  const softKick = (dest, t, vol = 0.14) => kick(dest, t, vol);
  const PENTA = [0, 2, 4, 7, 9];
  // Now and then a single melody note from the chord's pentatonic scale, so the loop never sounds the same twice.
  function sprinkle(dest, t, d, root, chance, vol = 0.03) {
    if (Math.random() > chance) return;
    const n = root + 36 + PENTA[Math.floor(Math.random() * PENTA.length)] - (Math.random() < 0.5 ? 12 : 0);
    keys(dest, t, n, d * (2 + Math.floor(Math.random() * 4)), vol);
  }

  /* ---------- Tracks (calm: no claps, no square leads, longer progressions) ---------- */
  const TRACKS = {
    // Lounge in F while people join: 8 jazzy chords.
    lobby: {
      bpm: 84,
      chords: [[41, [0, 4, 7, 11]], [40, [0, 3, 7, 10]], [38, [0, 3, 7, 10]], [36, [0, 4, 7, 11]],
               [46, [0, 4, 7, 11]], [45, [0, 3, 7, 10]], [43, [0, 3, 7, 10]], [36, [0, 5, 7, 10]]],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s === 0) { softBass(dest, t, bassNote(root), d * 7); pad(dest, t, iv.map((i) => root + 12 + i), d * 16, 0.007, 650); }
        if (s === 8) softBass(dest, t, bassNote(root) + 7, d * 5, 0.06);
        if (s === 0 || s === 10) chord(dest, t, root, iv, d * 4, 0.022);
        if (s % 4 === 2) shaker(dest, t);
        if (s % 2 === 0) sprinkle(dest, t, d, root, 0.18);
      },
    },
    // A quiet, steady pulse while a question is open. hurry: a bit more movement.
    question: {
      bpm: 92,
      chords: [[45, [0, 3, 7, 10]], [41, [0, 4, 7, 11]], [38, [0, 3, 7, 10]], [40, [0, 5, 7, 10]]],
      play(dest, t, d, s, bar, [root, iv], hurry) {
        if (s % 8 === 0) softBass(dest, t, bassNote(root), d * 6, 0.08);
        if (s === 0) pad(dest, t, iv.map((i) => root + 12 + i), d * 16, 0.006, 600);
        if (s % 4 === 0) shaker(dest, t, hurry ? 0.02 : 0.01);
        if (hurry && s % 2 === 1) shaker(dest, t, 0.012);
        if (s % (hurry ? 2 : 4) === 0) keys(dest, t, root + 24 + iv[(s / (hurry ? 2 : 4)) % iv.length], d * 2, hurry ? 0.022 : 0.016);
      },
    },
    // Warm and light for the scoreboard.
    scores: {
      bpm: 100,
      chords: [[36, [0, 4, 7, 11]], [45, [0, 3, 7, 10]], [41, [0, 4, 7, 11]], [43, [0, 4, 7, 10]]],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s === 0 || s === 8) softKick(dest, t, 0.12);
        if (s === 0) softBass(dest, t, bassNote(root), d * 6);
        if (s === 6 || s === 10) softBass(dest, t, bassNote(root) + 7, d * 2, 0.06);
        if (s === 0 || s === 6 || s === 12) chord(dest, t, root, iv, d * 3, 0.02);
        if (s % 4 === 2) shaker(dest, t, 0.014);
        if (s % 2 === 0) sprinkle(dest, t, d, root, 0.25, 0.028);
      },
    },
    // Happy but not loud, for the podium.
    final: {
      bpm: 108,
      chords: [[48, [0, 4, 7]], [43, [0, 4, 7]], [45, [0, 3, 7]], [41, [0, 4, 7, 11]]],
      tune: [
        [[0, 72, 2], [2, 76, 2], [4, 79, 2], [6, 84, 6], [12, 79, 2], [14, 84, 2]],
        [[0, 86, 4], [4, 83, 2], [6, 79, 6], [12, 83, 2], [14, 86, 2]],
        [[0, 84, 4], [4, 81, 2], [6, 76, 6], [12, 79, 2], [14, 81, 2]],
        [[0, 77, 4], [4, 81, 2], [6, 84, 4], [10, 86, 2], [12, 84, 4]],
      ],
      play(dest, t, d, s, bar, [root, iv]) {
        if (s % 8 === 0) softKick(dest, t, 0.16);
        if (s % 4 === 2) shaker(dest, t, 0.016);
        if (s % 4 === 0) softBass(dest, t, bassNote(root) + (s % 8 ? 12 : 0), d * 3);
        if (s === 0 || s === 8) chord(dest, t, root, iv, d * 6, 0.024);
        melody(dest, t, d, s, this.tune[bar % 4], (dd, tt, n, len) => keys(dd, tt, n, len, 0.04));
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
