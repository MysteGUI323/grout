/* Grout: comic-book sound. Effects are synthesised here; the announcer comes from voice.js and the
   background track from music.js. */
const Sound = (() => {
  'use strict';
  let ctx, music, voice, echo, talking, band, hiss;
  const semis = (n) => 2 ** (n / 12);
  const BAND = 0.2; // background music level

  function ready() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -12; limit.ratio.value = 8; limit.attack.value = 0.003; limit.release.value = 0.18;
      const master = ctx.createGain(); master.gain.value = 0.8;
      // Last stop: rounds off any peak that slips past the limiter, so nothing can crackle
      const guard = ctx.createWaveShaper();
      guard.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = (i - 1024) / 1024, a = Math.abs(x); return Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35)); });
      limit.connect(master).connect(guard).connect(ctx.destination);
      music = ctx.createGain(); music.gain.value = 0.5; music.connect(limit);
      voice = ctx.createGain(); voice.gain.value = 1; voice.connect(limit);
      band = ctx.createGain(); band.gain.value = BAND; band.connect(master); // kept out of the limiter, so loud hits do not make it pump
      // A small, dry room: just enough tail that hits do not stop dead
      const hall = ctx.createBuffer(2, ctx.sampleRate * 0.7, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = hall.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; }
      echo = ctx.createGain();
      const room = ctx.createConvolver(), soften = ctx.createBiquadFilter(), level = ctx.createGain();
      room.buffer = hall; soften.type = 'lowpass'; soften.frequency.value = 4200; level.gain.value = 0.2;
      echo.connect(soften).connect(room).connect(level).connect(limit);
      unpackVoice();
    }
    // A sound that comes due off screen must not wake the music up
    if (ctx.state === 'suspended' && !window.document?.hidden) ctx.resume();
    return ctx.currentTime + 0.01;
  }

  // Attack, then either decay straight away or hold before releasing
  function shape(at, length, volume, { attack = 0.004, hold = 0, wet = 0.2 } = {}) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + attack);
    if (hold) gain.gain.linearRampToValueAtTime(volume * 0.75, at + Math.max(attack + 0.01, length * hold));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(music);
    if (wet) { const send = ctx.createGain(); send.gain.value = wet; gain.connect(send).connect(echo); }
    return gain;
  }

  function slide(at, from, to, length, volume, type = 'sine', options) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    osc.connect(shape(at, length, volume, options));
    osc.start(at); osc.stop(at + length + 0.02);
  }

  function noise(at, length, volume, from, to, type = 'bandpass', q = 1, options) {
    // One stretch of noise serves every effect; each starts somewhere different in it
    if (!hiss) {
      hiss = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    src.buffer = hiss; src.loop = true; filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    src.connect(filter).connect(shape(at, length, volume, options));
    src.start(at, Math.random() * 3); src.stop(at + length);
  }

  // Brass section: detuned saws that scoop up to pitch, hold, and shake a little on long notes
  function brass(at, freqs, length, volume, bend = 1) {
    const filter = ctx.createBiquadFilter(), long = length > 0.35;
    filter.type = 'lowpass'; filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(600, at);
    filter.frequency.exponentialRampToValueAtTime(4800, at + 0.04);
    filter.frequency.exponentialRampToValueAtTime(long ? 2400 : 1600, at + length);
    filter.connect(shape(at, length, volume, { attack: 0.014, hold: long ? 0.6 : 0.5, wet: 0.35 }));
    let shakeOut;
    if (long) {
      const lfo = ctx.createOscillator(); shakeOut = ctx.createGain();
      lfo.frequency.value = 5.8; shakeOut.gain.setValueAtTime(0, at); shakeOut.gain.linearRampToValueAtTime(16, at + length * 0.6);
      lfo.connect(shakeOut); lfo.start(at); lfo.stop(at + length + 0.02);
    }
    for (const f of freqs) for (const detune of [-8, 8]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth'; osc.detune.value = detune;
      osc.frequency.setValueAtTime(f * 0.92, at);
      osc.frequency.exponentialRampToValueAtTime(f, at + 0.035);
      if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(f * bend, at + length);
      if (shakeOut) shakeOut.connect(osc.detune);
      osc.connect(filter);
      osc.start(at); osc.stop(at + length + 0.02);
    }
  }
  const chord = (root) => [root / 2, root, root * semis(4), root * semis(7)];
  const drum = (at, volume = 0.9, length = 0.35) => { slide(at, 190, 62, length, volume); slide(at, 480, 150, 0.09, volume * 0.6, 'triangle'); };
  const crash = (at, length, volume) => { noise(at, length, volume, 9000, 4200, 'highpass', 0.6, { wet: 0.3 }); noise(at, length * 0.6, volume * 0.6, 5200, 1800, 'bandpass', 0.5); };
  const blast = (at, power) => {
    slide(at, 280, 40, 0.45 + power * 0.12, 1.5);
    slide(at, 700, 110, 0.16, 0.9, 'square', { wet: 0.3 }); // the crack small speakers can carry
    noise(at, 0.4 + power * 0.16, 0.9 + power * 0.12, 7000, 220, 'lowpass', 0.8, { wet: 0.4 });
  };
  // Notes as [when, semitones, length]
  const play = (at, root, volume, notes) => notes.forEach(([when, n, length]) => brass(at + when, chord(root * semis(n)), length, volume));

  // Fanfares grow with the number of lines cleared
  const FANFARE = [null,
    [[0, 0, 0.13], [0.14, 0, 0.13], [0.28, 5, 1]],
    [[0, 0, 0.12], [0.13, 0, 0.12], [0.26, 4, 0.16], [0.44, 7, 1.15]],
    [[0, 0, 0.11], [0.12, 4, 0.11], [0.24, 7, 0.14], [0.4, 12, 1.35]],
    [[0, 0, 0.11], [0.12, 0, 0.11], [0.24, 5, 0.14], [0.4, 9, 0.16], [0.58, 12, 1.7]],
  ];

  const effects = {
    tap: (t) => { slide(t, 900, 380, 0.09, 0.7, 'triangle', { wet: 0.12 }); noise(t, 0.04, 0.7, 3000, 1500); },
    lift: (t) => { noise(t, 0.2, 1.3, 600, 4600, 'bandpass', 1.4, { attack: 0.05, wet: 0.15 }); slide(t, 300, 900, 0.13, 0.5, 'triangle', { wet: 0.15 }); },
    set: (t) => { slide(t, 230, 55, 0.36, 1.7); slide(t, 640, 160, 0.17, 1.4, 'triangle', { wet: 0.45 }); noise(t, 0.12, 1.2, 5200, 700, 'lowpass', 1, { wet: 0.3 }); },
    // Two bright notes that climb as a clean run grows; the full run rings out as a chord
    clean: (t, { run }) => {
      const base = 520 * semis([0, 2, 4, 7, 9][run - 1]), bell = (at, f, length, v) => { slide(at, f, f, length, v, 'triangle', { wet: 0.4 }); slide(at, f * 2, f * 2, length * 0.6, v * 0.35, 'sine', { wet: 0.3 }); };
      bell(t + 0.07, base, 0.16, 0.75); bell(t + 0.15, base * semis(5), run === 5 ? 0.8 : 0.4, 0.85);
      if (run === 5) { bell(t + 0.23, base * semis(9), 0.8, 0.6); bell(t + 0.31, base * semis(12), 0.9, 0.7); }
    },
    back: (t) => { for (let i = 0; i < 5; i++) slide(t + i * 0.075, 360 - i * 36, 200 - i * 20, 0.09, 0.6 - i * 0.09, 'triangle', { wet: 0.2 }); },
    clear: (t, { lines, streak, swept }) => {
      const size = Math.min(lines, 4), notes = FANFARE[size];
      blast(t, size);
      if (swept) return; // the clean-board fanfare takes over
      play(t + 0.06, 220 * semis(Math.min(streak - 1, 9)), 0.31, notes);
      const last = t + 0.06 + notes.at(-1)[0];
      drum(last, 0.8 + size * 0.1);
      crash(last, 0.7 + size * 0.25, 0.22 + size * 0.05);
    },
    // Powers. `t` already includes how long each one waits for its turn.
    boom: (t) => { blast(t, 4); slide(t, 120, 28, 1.3, 1.7); noise(t + 0.05, 1.3, 1, 1400, 90, 'lowpass', 0.7, { wet: 0.4 }); crash(t, 1.2, 0.35); },
    whoosh: (t) => {
      noise(t, 0.7, 3, 500, 7500, 'bandpass', 1.2, { attack: 0.12, wet: 0.35 }); slide(t, 160, 1500, 0.42, 0.6, 'sawtooth', { attack: 0.05 });
      drum(t + 0.36, 1.3); slide(t + 0.36, 110, 34, 0.6, 1.2); crash(t + 0.36, 1, 0.38);
    },
    zap: (t) => {
      for (let i = 0; i < 7; i++) { const at = t + i * 0.055; slide(at, 2600 - i * 210 + (i % 2) * 900, 240 + (i % 3) * 120, 0.085, 0.6, 'square', { wet: 0.25 }); noise(at, 0.06, 1.4, 8000, 3000, 'highpass', 0.7); }
      slide(t + 0.36, 900, 60, 0.75, 0.9, 'sawtooth', { wet: 0.35 }); drum(t + 0.36, 1.3); crash(t + 0.36, 0.8, 0.25);
    },
    splat: (t) => { slide(t, 420, 80, 0.2, 1.5); noise(t, 0.2, 1.8, 2600, 350, 'lowpass', 3); [0, 4, 7, 12].forEach((n, i) => slide(t + 0.2 + i * 0.08, 520 * semis(n), 530 * semis(n), i === 3 ? 0.7 : 0.26, 0.7, 'triangle', { wet: 0.4 })); },
    pour: (t) => { [0, 0.07, 0.15, 0.24].forEach((d, i) => slide(t + d, 260 + i * 60, 110 + i * 25, 0.15, 2 - i * 0.15)); noise(t, 0.4, 2.2, 1700, 380, 'lowpass', 4, { attack: 0.03 }); drum(t + 0.28, 1.4); slide(t + 0.28, 130, 45, 0.4, 1.2); },
    lost: (t) => { slide(t, 460, 120, 0.6, 0.8, 'sawtooth', { wet: 0.35 }); noise(t, 0.45, 0.8, 1800, 260); },
    sweep: (t) => {
      noise(t, 0.5, 0.7, 300, 7000, 'bandpass', 1.4, { attack: 0.4 });
      play(t + 0.4, 262, 0.26, [[0, 0, 0.13], [0.15, 0, 0.13], [0.3, 5, 0.2], [0.52, 9, 0.2], [0.74, 12, 1.5]]);
      [0, 0.3, 0.52, 0.74].forEach((d) => drum(t + 0.4 + d)); crash(t + 1.14, 1.6, 0.4);
    },
    end: (t) => {
      [[0, 0, 0.32], [0.34, -1, 0.32], [0.68, -2, 0.32]].forEach(([d, n, l]) => brass(t + d, [220 * semis(n), 110 * semis(n), 261.6 * semis(n)], l, 0.28, 0.98));
      brass(t + 1.02, [220 * semis(-5), 110 * semis(-5), 261.6 * semis(-5)], 1.3, 0.3, 0.86);
      drum(t + 1.02, 1.2, 0.8);
    },
    record: (t) => {
      play(t, 233, 0.25, [[0, 0, 0.13], [0.15, 0, 0.13], [0.3, 0, 0.13], [0.45, 5, 0.3], [0.78, 3, 0.16], [0.96, 5, 0.16], [1.14, 12, 1.9]]);
      [0, 0.45, 0.78, 0.96, 1.14].forEach((d) => drum(t + d, 1));
      for (let i = 0; i < 8; i++) drum(t + 0.8 + i * 0.045, 0.25 + i * 0.06, 0.12);
      crash(t + 1.14, 2.1, 0.45);
    },
  };

  // ---- Announcer ----
  const lines = new Map();
  function bytesOf(text) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
    const raw = atob(text), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }
  // Unpacks his lines one at a time while the game is idle, so none holds up the move that needs it
  function unpackVoice() {
    const later = window.requestIdleCallback || ((job) => setTimeout(job, 50));
    const next = () => {
      if (typeof VOICE === 'undefined') return void setTimeout(next, 500); // still loading
      const name = Object.keys(VOICE.lines).find((n) => !lines.has(n));
      if (name) { line(name); later(next); }
    };
    later(next);
  }
  function line(name) {
    if (!lines.has(name)) {
      const bytes = bytesOf(VOICE.lines[name]), view = new DataView(bytes.buffer), buffer = ctx.createBuffer(1, bytes.length >> 1, VOICE.rate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = view.getInt16(i * 2, true) / 32768;
      lines.set(name, buffer);
    }
    return lines.get(name);
  }

  // Plays one line, clean and natural. A new line replaces one still being spoken.
  function say(name, delay = 0) {
    const from = ready() + delay, src = ctx.createBufferSource();
    try { talking?.stop(); } catch { /* already finished */ }
    talking = src;
    src.buffer = line(name);
    src.connect(voice); src.start(from);
    // Effects step back a little while he talks
    music.gain.cancelScheduledValues(from);
    music.gain.setTargetAtTime(0.3, from, 0.05);
    music.gain.setTargetAtTime(0.5, from + src.buffer.duration, 0.2);
    dip(from, src.buffer.duration);
  }

  // ---- Background music ----
  // The track repeats every 32 beats at 130 BPM. Looping between two matching points inside it avoids the
  // slivers of silence an MP3 has at each end.
  const LOOP = 5 * 32 * 60 / 130, LOOP_FROM = 6.92385;
  let wanted = false, song, tune, lowUntil = 0;

  function loadSong() {
    return song ||= new Promise((done, fail) => {
      if (window.MUSIC) return done();
      const script = document.createElement('script');
      script.src = 'music.js'; script.onload = done; script.onerror = fail;
      document.head.append(script);
    }).then(() => {
      const bytes = bytesOf(window.MUSIC);
      window.MUSIC = null; // decoded copy is all we need from here
      return ctx.decodeAudioData(bytes.buffer);
    });
  }

  async function setMusic(on) {
    wanted = on;
    if (!on) {
      if (tune) { const old = tune, t = ctx.currentTime; tune = null; old.fade.gain.setTargetAtTime(0, t, 0.08); old.src.stop(t + 0.5); }
      return;
    }
    ready();
    let buffer;
    try { buffer = await loadSong(); } catch { return; } // the game plays on without music
    if (!wanted || tune) return;
    const src = ctx.createBufferSource(), fade = ctx.createGain(), t = ctx.currentTime;
    src.buffer = buffer; src.loop = true; src.loopStart = LOOP_FROM; src.loopEnd = LOOP_FROM + LOOP;
    fade.gain.setValueAtTime(0, t); fade.gain.linearRampToValueAtTime(1, t + 1.2);
    src.connect(fade).connect(band); src.start(t);
    tune = { src, fade };
  }

  // The band drops back for fanfares and the announcer, then returns once the last of them is done
  function dip(from, length) {
    lowUntil = Math.max(lowUntil, from + length);
    band.gain.cancelScheduledValues(from);
    band.gain.setTargetAtTime(BAND * 0.35, from, 0.04);
    band.gain.setTargetAtTime(BAND, lowUntil, 0.35);
  }
  const DIPS = { clear: ({ lines }) => 0.8 + Math.min(lines, 4) * 0.3, boom: () => 1, whoosh: () => 0.7, zap: () => 0.8, sweep: () => 2.1, end: () => 2.2, record: () => 3 };

  // No music from a pocket: go silent whenever the game is off screen
  if (window.document) document.addEventListener('visibilitychange', () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });

  return {
    on: true, voiceOn: true,
    music: setMusic,
    play(name, detail) {
      if (!this.on) return;
      const t = ready() + (detail?.delay || 0);
      effects[name](t, detail);
      if (DIPS[name]) dip(t, DIPS[name](detail));
    },
    say(name, delay) { if (this.on && this.voiceOn && typeof VOICE !== 'undefined') say(name, delay); },
  };
})();
