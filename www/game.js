/* Grout: drawing, touch and saving. The rules live in core.js. */
(() => {
  'use strict';
  const { N, SHAPES, STREAK_GRACE, CLEAN_CAP, POWER, GROUT_COLOR, MAX_CHARGES, colorOf, powerOf, tile } = Core;
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage'), g = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TITLE = 'Bangers, Impact, sans-serif';

  const INK = '#06070b', LINE = '#f4f7fc', BLUE = '#1f6fe0', SKY = '#7fb6ff', GOLD = '#ffc531', EMBER = '#ff7a1a';
  // Each block is one flat colour, plus a darker one for its lower edge.
  const PAINT = [null, ['#2a7bf0', '#1650a8'], ['#e5484d', '#9f2833'], ['#ffc531', '#cf8a0c'], ['#2fb866', '#1b7a43'], ['#8a4fe0', '#5a2ea0'], ['#ff74b1', '#c03f7d'], ['#dfe8f8', '#a3b5d6']]; // the last is poured grout

  // ---- Saving: the Android app supplies `Phone`; a browser uses localStorage. ----
  const phone = window.Phone;
  const KEY = 'grout';
  let saved = null;
  try { saved = JSON.parse((phone ? phone.load() : localStorage.getItem(KEY)) || 'null'); } catch { saved = null; }
  const settings = { sound: saved?.settings?.sound !== false, music: (saved?.settings?.music ?? saved?.settings?.sound) !== false, voice: saved?.settings?.voice !== false, buzz: saved?.settings?.buzz !== false };
  // Each mode keeps its own game in progress and its own best. Classic stays where older saves put it.
  function loadRun(name, run) {
    const game = Core.restore(run?.game), count = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
    if (game?.mode === name) return { state: game, bestBefore: Number.isSafeInteger(run.bestBefore) ? run.bestBefore : game.best };
    // The game itself is unreadable, but the best score may not be
    const best = Math.max(count(run?.bestBefore), count(run?.game?.best));
    return { state: Core.newGame(best, Math.random, name), bestBefore: best };
  }
  const runs = { classic: loadRun('classic', saved), powered: loadRun('powered', saved?.powered) };
  let mode = saved?.mode === 'powered' ? 'powered' : 'classic';
  let { state, bestBefore } = runs[mode];
  let learned = !!saved?.learned, metPowers = !!saved?.metPowers;
  Sound.on = settings.sound; Sound.voiceOn = settings.voice;
  // The app may play straight away; browsers only allow it from the first touch.
  const startMusic = () => { if (settings.music) Sound.music(true); };
  if (phone) startMusic();
  else for (const touch of ['pointerdown', 'pointerup']) addEventListener(touch, startMusic, { once: true, capture: true });

  function save() {
    runs[mode] = { state, bestBefore };
    const { classic, powered } = runs;
    const text = JSON.stringify({ mode, game: classic.state, bestBefore: classic.bestBefore, powered: { game: powered.state, bestBefore: powered.bestBefore }, settings, learned, metPowers });
    try { phone ? phone.save(text) : localStorage.setItem(KEY, text); } catch { /* play on unsaved */ }
  }
  const buzz = (ms) => { if (settings.buzz) phone ? phone.buzz(ms) : navigator.vibrate?.(ms); };

  // ---- Layout ----
  const HEAD = 128;
  let W, H, L, dpr = 1, scene, sprites = new Map(), glyphs = new Map();
  const snap = (v) => Math.round(v * dpr) / dpr;

  let dollopArt = null, hintArt = null;
  // Anything that looks the same from one frame to the next is painted once and kept as a picture, so drawing
  // a frame is mostly copying. All of it is thrown away when the layout changes.
  let boardArt = null, boardOf = null, pieceArt = new WeakMap(), barArt = null, streakArt = null, shardArt = new Map();
  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = innerWidth; H = innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    sprites = new Map(); glyphs = new Map(); dollopArt = hintArt = boardArt = boardOf = barArt = streakArt = null; pieceArt = new WeakMap(); shardArt = new Map();
    for (const n of notes) n.art = n.callArt = null;
    // Cells are a whole number of device pixels, so joined blocks have no hairline gaps.
    const strip = mode === 'powered' ? 58 : 0, room = H - 202 - strip; // the strip holds grout charges
    const cell = Math.floor(Math.max(20, Math.min((Math.min(W, 560) - 36) / N, room / (N + 3.3))) * dpr) / dpr;
    const size = cell * N, shelfH = Math.min(cell * 3.9, room - size), spare = Math.max(0, room - size - shelfH);
    const x = snap((W - size) / 2), headY = 14 + spare * 0.3, y = snap(headY + HEAD + 16 + spare * 0.12);
    const slotW = (size + 16) / 3;
    L = { cell, size, x, y, headY, slotW, shelfH, stripY: snap(y + size + 26 + spare * 0.08), shelfY: snap(y + size + 28 + strip + spare * 0.13), mini: Math.floor(Math.min(slotW / 5.7, shelfH / 5.7) * dpr) / dpr };
    Object.assign($('menuButton').style, { visibility: 'visible', left: `${x + size + 8 - 54}px`, top: `${headY + 18}px` });
    scene = paintScene();
    draw();
  }

  // ---- Ink helpers (each draws on the context it is given) ----
  function frame(p, x, y, w, h, lean) {
    p.beginPath();
    p.moveTo(x + 5, y + lean); p.quadraticCurveTo(x + w / 2, y - 2, x + w - 4, y - lean);
    p.quadraticCurveTo(x + w + 1, y, x + w, y + 6); p.quadraticCurveTo(x + w + 2, y + h / 2, x + w - lean, y + h - 5);
    p.quadraticCurveTo(x + w, y + h, x + w - 7, y + h); p.quadraticCurveTo(x + w / 2, y + h + 2, x + 6, y + h - lean);
    p.quadraticCurveTo(x, y + h, x, y + h - 6); p.quadraticCurveTo(x - 2, y + h / 2, x + lean, y + 6);
    p.quadraticCurveTo(x, y, x + 5, y + lean); p.closePath();
  }
  // A comic panel: hard offset shadow, fill, optional artwork clipped inside, white ink line on top.
  function panel(p, x, y, w, h, { fill, shadow, lean = 1.5, drop = 6, art }) {
    p.save(); p.translate(drop, drop + 1); frame(p, x, y, w, h, lean); p.fillStyle = shadow; p.fill(); p.restore();
    p.save(); frame(p, x, y, w, h, lean); p.fillStyle = fill; p.fill();
    if (art) { p.clip(); art(); }
    p.restore();
    frame(p, x, y, w, h, lean); p.lineWidth = 3; p.strokeStyle = LINE; p.stroke();
  }
  // Dots that grow along a direction
  function halftone(p, x, y, w, h, step, color, strength) {
    p.fillStyle = color; p.beginPath();
    for (let j = 0, dy = 0; dy <= h + step; j++, dy += step * 0.6) for (let dx = (j % 2) * step * 0.5; dx <= w + step; dx += step) {
      const r = step * 0.62 * Math.min(1, strength(dx / w, dy / h));
      if (r > 0.25) { p.moveTo(x + dx + r, y + dy); p.arc(x + dx, y + dy, r, 0, 7); }
    }
    p.fill();
  }
  function rays(p, cx, cy, reach, count, color, inner = 0) {
    p.fillStyle = color; p.beginPath();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 3) * 0.05, half = 0.012 + (i % 4) * 0.009, near = inner * (1 + (i % 5) * 0.13);
      p.moveTo(cx + Math.cos(a) * near, cy + Math.sin(a) * near);
      p.lineTo(cx + Math.cos(a - half) * reach, cy + Math.sin(a - half) * reach); p.lineTo(cx + Math.cos(a + half) * reach, cy + Math.sin(a + half) * reach);
    }
    p.fill();
  }
  function burst(p, rx, ry, points, fill) {
    const spikes = () => { p.beginPath(); for (let i = 0; i < points * 2; i++) { const a = (i / points) * Math.PI - 0.3, k = i % 2 ? 0.73 : 0.94 + 0.09 * (i % 3); p.lineTo(Math.cos(a) * rx * k, Math.sin(a) * ry * k); } p.closePath(); };
    p.save(); p.translate(4, 5); spikes(); p.fillStyle = INK; p.fill(); p.restore();
    spikes(); p.fillStyle = fill; p.fill(); p.lineJoin = 'miter'; p.lineWidth = 3; p.strokeStyle = LINE; p.stroke();
  }
  function lettering(p, text, x, y, size, fill = '#ffffff', ink = size * 0.2) {
    p.font = `400 ${size}px ${TITLE}`; p.textAlign = 'center'; p.textBaseline = 'middle'; p.lineJoin = 'round';
    p.lineWidth = ink; p.strokeStyle = INK; p.strokeText(text, x, y); p.fillStyle = fill; p.fillText(text, x, y);
  }
  // A white caption box, slightly tilted
  function caption(p, text, x, y, size, tilt, fill = '#ffffff') {
    p.save(); p.translate(x, y); p.rotate(tilt);
    p.font = `400 ${size}px ${TITLE}`; p.textAlign = 'center'; p.textBaseline = 'middle';
    const w = p.measureText(text).width + size * 1.1, h = size * 1.45;
    p.fillStyle = INK; p.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);
    p.fillStyle = fill; p.fillRect(-w / 2, -h / 2, w, h); p.lineWidth = 2.5; p.strokeStyle = INK; p.strokeRect(-w / 2, -h / 2, w, h);
    p.fillStyle = INK; p.fillText(text, 0, size * 0.06);
    p.restore();
  }

  function sheet(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
    const p = c.getContext('2d'); p.scale(dpr, dpr);
    return [c, p];
  }
  // A picture of something centred on (cx, cy), lined up with the screen's pixels so it lands there unblurred.
  function stamp(cx, cy, halfW, halfH, paint) {
    const left = snap(cx - halfW), top = snap(cy - halfH), [c, p] = sheet(halfW * 2, halfH * 2);
    p.translate(cx - left, cy - top); paint(p);
    return { c, dx: left - cx, dy: top - cy, w: c.width / dpr, h: c.height / dpr };
  }
  const place = (art, cx, cy, scale = 1) => g.drawImage(art.c, cx + art.dx * scale, cy + art.dy * scale, art.w * scale, art.h * scale);

  // Everything that never moves, painted once per screen size.
  function paintScene() {
    const { cell, size, x, y, headY, slotW, stripY, shelfY, shelfH } = L, [c, p] = sheet(W, H), accent = mode === 'powered' ? EMBER : BLUE;
    rays(p, x + size / 2, y + size / 2, Math.hypot(W, H), 46, 'rgb(61 139 255 / .1)', size * 0.5);

    // Title plate
    const plateW = size + 16 - 68;
    panel(p, x - 8, headY + 12, plateW, 82, { fill: BLUE, shadow: '#ffffff', lean: 2.5, art: () => {
      rays(p, x + plateW * 0.42, headY + 56, plateW, 34, '#3d8bff', 34);
      halftone(p, x - 8, headY + 12, plateW, 82, 8, 'rgb(6 20 60 / .42)', (u, v) => v * 1.25 - 0.62 + u * 0.12);
    } });
    caption(p, 'SCORE', x + 30, headY + 13, 17, -0.05);

    // Board
    panel(p, x - 8, y - 8, size + 16, size + 16, { fill: '#0b0e16', shadow: accent });
    p.fillStyle = '#182032'; p.beginPath();
    for (let k = 0; k < N * N; k++) p.roundRect(x + (k % N) * cell + cell * 0.05, y + Math.floor(k / N) * cell + cell * 0.05, cell * 0.9, cell * 0.9, cell * 0.1);
    p.fill();

    // Three wells for grout charges
    if (mode === 'powered') {
      caption(p, 'GROUT', x + 24, stripY + 20, 17, -0.04);
      for (let i = 0; i < MAX_CHARGES; i++) {
        p.beginPath(); p.roundRect(wellX(i) - 18, stripY + 1, 36, 36, 7); p.fillStyle = '#0b0e16'; p.fill();
        p.lineWidth = 2; p.setLineDash([6, 5]); p.strokeStyle = 'rgb(127 182 255 / .55)'; p.stroke(); p.setLineDash([]);
      }
    }

    // Tray: a three-panel comic strip
    for (let i = 0; i < 3; i++) {
      const px = x - 8 + slotW * i + (i ? 5 : 0), pw = slotW - (i === 1 ? 10 : 5);
      panel(p, px, shelfY, pw, shelfH, { fill: '#0d1b38', shadow: accent, lean: [2.5, -2, 2.5][i], drop: 5, art: () => {
        halftone(p, px, shelfY, pw, shelfH, 9, 'rgb(61 139 255 / .3)', (u, v) => v * 0.9 - 0.42 + (i - 1) * (u - 0.5) * 0.3);
      } });
    }
    return c;
  }

  const wellX = (i) => L.x + 78 + i * 45;
  // A dollop of grout: one charge
  const DOLLOP = new Path2D('M0 9Q0 0 9 0H43Q52 0 52 9V47Q52 53 48 53Q44 53 44 47V44Q44 41 42 41Q40 41 40 44V62Q40 68 35 68Q30 68 30 62V43Q30 40 28 40Q26 40 26 43V46Q26 50 22.5 50Q19 50 19 46V43Q19 40 17 40Q15 40 15 43V55Q15 60 10 60Q5 60 5 55V45Q0 44 0 38Z');
  function dollop(x, y, s) {
    if (!dollopArt) {
      const [c, p] = sheet(68, 84);
      p.translate(8, 8); p.lineJoin = 'round'; p.lineWidth = 9; p.strokeStyle = INK; p.stroke(DOLLOP); p.lineWidth = 4; p.strokeStyle = SKY; p.stroke(DOLLOP);
      p.fillStyle = '#ffffff'; p.fill(DOLLOP); p.fillStyle = '#c9d8f2'; p.beginPath(); p.roundRect(8, 7, 26, 6, 3); p.fill();
      dollopArt = c;
    }
    const k = s / 52;
    g.drawImage(dollopArt, x - s / 2 - 8 * k, y - s / 2 - 8 * k, 68 * k, 84 * k);
  }

  // ---- Blocks: neighbours of the same colour join into one inked shape ----
  // `at(dr, dc)` says whether that neighbour belongs to the same shape.
  function joins(at) {
    const n = at(-1, 0), e = at(0, 1), s = at(1, 0), w = at(0, -1);
    return (n && 1) | (e && 2) | (s && 4) | (w && 8) | (n && e && !at(-1, 1) && 16) | (s && e && !at(1, 1) && 32) | (s && w && !at(1, -1) && 64) | (n && w && !at(-1, -1) && 128);
  }
  // A power tile stands apart from the rest of its piece.
  const joinCache = new Map();
  function pieceJoins({ shape, power, at }) {
    const lone = power ? at : -1, id = shape * 10 + lone;
    if (!joinCache.has(id)) {
      const cells = SHAPES[shape].cells, has = new Set(cells.filter((_, i) => i !== lone).map(([r, c]) => r * 9 + c));
      joinCache.set(id, cells.map(([r, c], i) => (i === lone ? 0 : joins((dr, dc) => c + dc >= 0 && c + dc < 9 && has.has((r + dr) * 9 + c + dc)))));
    }
    return joinCache.get(id);
  }
  const boardJoins = (grid, k) => {
    if (powerOf(grid[k])) return 0;
    const r = Math.floor(k / N), c = k % N;
    return joins((dr, dc) => r + dr >= 0 && r + dr < N && c + dc >= 0 && c + dc < N && grid[(r + dr) * N + c + dc] === grid[k]);
  };

  // Each power is a tile of its own, drawn edge to edge in a unit square.
  const star = (p, x, y, r) => { p.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, d = i % 2 ? r * 0.45 : r; p.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } p.closePath(); };
  const POWER_ART = {
    [POWER.BOMB]: (p) => {
      p.fillStyle = '#23252f'; p.fillRect(0, 0, 1, 1);
      p.fillStyle = '#5d6175'; p.fillRect(0, 0, 1, 0.2); p.fillRect(0, 0, 0.2, 1);
      p.fillStyle = '#0c0d13'; p.fillRect(0, 0.8, 1, 0.2);
    },
    [POWER.GROUT]: (p) => {
      p.fillStyle = BLUE; p.fillRect(0, 0, 1, 1);
      p.save(); p.scale(1 / 52, 0.92 / 68); p.fillStyle = '#ffffff'; p.fillRect(0, 0, 52, 20); p.fill(DOLLOP); p.restore();
      p.fillStyle = '#c9d8f2'; p.beginPath(); p.roundRect(0.18, 0.18, 0.5, 0.09, 0.045); p.fill();
    },
    [POWER.ROCKET]: (p) => {
      p.fillStyle = GOLD; p.fillRect(0, 0, 1, 1); p.fillStyle = '#e5484d';
      for (const x of [-0.12, 0.38]) { p.beginPath(); p.moveTo(x, 0); p.lineTo(x + 0.27, 0); p.lineTo(x + 0.62, 0.5); p.lineTo(x + 0.27, 1); p.lineTo(x, 1); p.lineTo(x + 0.35, 0.5); p.fill(); }
      p.fillStyle = 'rgb(60 10 0 / .3)'; p.fillRect(0, 0.8, 1, 0.2);
    },
    // Zap wears the colour it will wipe out
    [POWER.ZAP]: (p, [paint, shade]) => {
      p.fillStyle = paint; p.fillRect(0, 0, 1, 1); p.fillStyle = shade; p.fillRect(0, 0.8, 1, 0.2);
      p.beginPath(); p.moveTo(0.68, -0.05); p.lineTo(0.24, 0.55); p.lineTo(0.47, 0.55); p.lineTo(0.3, 1.05); p.lineTo(0.8, 0.41); p.lineTo(0.56, 0.41); p.lineTo(0.86, -0.05); p.closePath();
      p.lineJoin = 'miter'; p.lineWidth = 0.13; p.strokeStyle = INK; p.stroke(); p.fillStyle = '#fff04d'; p.fill();
    },
  };
  const RIM = { [POWER.BOMB]: '#ff5a1f', [POWER.GROUT]: LINE, [POWER.ROCKET]: LINE, [POWER.ZAP]: '#fff04d' };

  function sprite(value, size, join) {
    const id = `${value}:${size}:${join}`, color = colorOf(value), power = powerOf(value);
    if (sprites.has(id)) return sprites.get(id);
    const [c, p] = sheet(size, size), [paint, shade] = PAINT[color];
    const up = join & 1, right = join & 2, down = join & 4, left = join & 8;
    p.scale(size, size);
    const body = (inset, r) => {
      const x0 = left ? 0 : inset, y0 = up ? 0 : inset, x1 = right ? 1 : 1 - inset, y1 = down ? 1 : 1 - inset;
      p.beginPath(); p.roundRect(x0, y0, x1 - x0, y1 - y0, [up || left ? 0 : r, up || right ? 0 : r, down || right ? 0 : r, down || left ? 0 : r]);
    };
    if (power) {
      body(0.025, 0.17); p.fillStyle = RIM[power]; p.fill();
      p.save(); body(0.095, 0.11); p.clip(); POWER_ART[power](p, PAINT[color]); p.restore();
      // The bomb's lit corner breaks out over its rim
      if (power === POWER.BOMB) for (const [paint, r] of [[INK, 0.33], ['#ff5a1f', 0.29], ['#ffe14d', 0.2], ['#ffffff', 0.1]]) { star(p, 0.71, 0.29, r); p.fillStyle = paint; p.fill(); }
      sprites.set(id, c);
      return c;
    }
    body(0.025, 0.17); p.fillStyle = LINE; p.fill();
    p.save(); body(0.085, 0.115); p.clip();
    p.fillStyle = paint; p.fillRect(0, 0, 1, 1);
    p.fillStyle = shade;
    if (!down) p.fillRect(0, 0.79, 1, 0.21);
    // Faint score lines keep the cells countable
    p.globalAlpha = 0.6;
    if (right) p.fillRect(0.982, 0, 0.018, 1);
    if (left) p.fillRect(0, 0, 0.018, 1);
    if (down) p.fillRect(0, 0.982, 1, 0.018);
    if (up) p.fillRect(0, 0, 1, 0.018);
    p.restore();
    // Inside corners of the outline
    p.fillStyle = LINE;
    if (join & 16) p.fillRect(0.915, 0, 0.085, 0.085);
    if (join & 32) p.fillRect(0.915, 0.915, 0.085, 0.085);
    if (join & 64) p.fillRect(0, 0.915, 0.085, 0.085);
    if (join & 128) p.fillRect(0, 0, 0.085, 0.085);
    sprites.set(id, c);
    return c;
  }
  // The whole piece as one picture; `raised` adds the hard shadow it casts while it is being dragged.
  const DROP = 7;
  function piece(p, x, y, size, drawn = size, raised = false) {
    if (!pieceArt.has(p)) pieceArt.set(p, new Map());
    const kept = pieceArt.get(p), id = raised ? -size : size, k = drawn / size;
    if (!kept.has(id)) {
      const { w, h, cells } = SHAPES[p.shape], join = pieceJoins(p), [c, q] = sheet(w * size + (raised ? DROP + 1 : 0), h * size + (raised ? DROP + 1 : 0));
      const tiles = () => cells.forEach(([r, col], i) => q.drawImage(sprite(p.power && p.at === i ? tile(p.color, p.power) : p.color, size, join[i]), col * size, r * size, size, size));
      if (raised) {
        q.shadowColor = 'rgb(3 6 16 / .8)'; q.shadowOffsetX = q.shadowOffsetY = DROP * dpr;
        // Shadow first, then the piece, so one cell never shades the next
        tiles(); q.shadowColor = 'transparent';
      }
      tiles();
      kept.set(id, c);
    }
    const art = kept.get(id);
    g.drawImage(art, x, y, (art.width / dpr) * k, (art.height / dpr) * k);
  }
  // Every tile on the board, repainted only after a move
  function boardPicture() {
    if (boardOf !== state.grid) {
      const { cell, size } = L;
      boardArt ||= sheet(size, size);
      const [, p] = boardArt;
      p.clearRect(0, 0, size, size);
      for (let k = 0; k < N * N; k++) if (state.grid[k]) p.drawImage(sprite(state.grid[k], cell, boardJoins(state.grid, k)), (k % N) * cell, Math.floor(k / N) * cell, cell, cell);
      boardOf = state.grid;
    }
    return boardArt[0];
  }
  // Which pieces in hand still have somewhere to go
  let fits = [], fitsFor = null;
  function placeable() {
    if (fitsFor !== state) { fitsFor = state; fits = state.hand.map((p) => !!p && Core.fitsAnywhere(state.grid, SHAPES[p.shape])); }
    return fits;
  }

  // ---- Score lettering: chunky white digits dipped in gold halftone, with a solid ink drop ----
  function glyph(ch, size) {
    const id = ch + size;
    if (glyphs.has(id)) return glyphs.get(id);
    const font = `400 ${size}px ${TITLE}`, pad = size * 0.24, deep = Math.round(size * 0.11);
    g.font = font;
    const wide = g.measureText(ch).width, w = wide + pad * 2, h = size * 1.4;
    const [c, p] = sheet(w, h), [face, f] = sheet(w, h);
    for (const q of [p, f]) { q.font = font; q.textBaseline = 'middle'; q.lineJoin = 'round'; }
    p.strokeStyle = p.fillStyle = INK; p.lineWidth = size * 0.15;
    for (let i = deep; i >= 0; i--) p.strokeText(ch, pad + i * 0.8, h / 2 + i);
    f.fillStyle = '#ffffff'; f.fillText(ch, pad, h / 2);
    f.globalCompositeOperation = 'source-atop';
    halftone(f, 0, h * 0.22, w, h * 0.56, Math.max(4, size * 0.095), GOLD, (u, v) => v * 1.7 - 0.62);
    p.drawImage(face, 0, 0, w, h);
    const made = { c, wide, w, h, pad };
    glyphs.set(id, made);
    return made;
  }
  function number(p, text, x, y, size, room, hop = () => 0) {
    // Digits are painted once at full size and scaled down for longer scores
    const art = size, full = [...text].reduce((sum, ch) => sum + glyph(ch, art).wide + art * 0.02, 0);
    while (size > 24 && (full * size) / art > room) size -= 2;
    const k = size / art;
    [...text].forEach((ch, i) => {
      const made = glyph(ch, art), wide = made.wide * k, lift = hop(text.length - i);
      p.save();
      p.translate(x + wide / 2, y + [1.5, -2, 0.5, -1][i % 4] - lift * size * 0.2);
      p.rotate([-0.05, 0.035, -0.02, 0.05][i % 4]); p.scale(1 + lift * 0.14, 1 + lift * 0.14);
      p.drawImage(made.c, -wide / 2 - made.pad * k, (-made.h / 2) * k, made.w * k, made.h * k);
      p.restore();
      x += wide + size * 0.02;
    });
  }

  // ---- Animation ----
  let drag = null, returning = null, fades = [], chips = [], notes = [], blasts = [], landed = null, shake = null;
  let dealtAt = -1e9, endAt = 0, streakAt = -1e9, shownScore = state.score, shownText = '', hops = [], frameId = 0, lastTick = 0;
  const ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
  const redraw = () => { if (!frameId) frameId = requestAnimationFrame(tick); };

  function tick(now) {
    const beat = Math.min(3, (now - lastTick) / (1000 / 60)); // how many 60ths of a second this frame covers
    frameId = 0; lastTick = now;
    fades = fades.filter((f) => now < f.at + 260);
    chips = chips.filter((p) => now < p.at + 620);
    notes = notes.filter((n) => now < n.at + n.life);
    blasts = blasts.filter((b) => now < b.at + b.life);
    if (landed && now > landed.at + 180) landed = null;
    if (shake && now > shake.at + 260) shake = null;
    if (returning && now > returning.at + 170) returning = null;
    if (shownScore !== state.score) shownScore = shownScore > state.score ? state.score : Math.min(state.score, shownScore + Math.max(1, Math.round((state.score - shownScore) * (1 - 0.875 ** beat))));
    draw(now);
    if (fades.length || chips.length || notes.length || blasts.length || landed || shake || returning || shownScore !== state.score || now < dealtAt + 420 || now < streakAt + 320 || hops.some((at) => now < at + 220) || (endAt && now < endAt + 900)) redraw();
  }

  function drawHeader(now) {
    const { x, size, headY } = L, plateW = size + 16 - 68, right = x - 8 + plateW;
    const streaking = state.streak > 1;

    // Digits hop as they change, counted from the right so commas do not disturb them
    const text = shownScore.toLocaleString('en-US');
    if (text !== shownText) {
      if (shownText && !calm) for (let i = 1; i <= text.length; i++) if (text.at(-i) !== shownText.at(-i)) hops[i] = now;
      shownText = text;
    }
    number(g, text, x + 10, headY + 56, 74, plateW - (streaking ? 116 : 36), (i) => (hops[i] ? 1 - ease((now - hops[i]) / 220) : 0));

    if (streaking) {
      const pop = calm ? 1 : 1 + 0.35 * (1 - ease((now - streakAt) / 300)), left = STREAK_GRACE - state.idle, id = `${state.streak}:${left}`;
      if (streakArt?.id !== id) streakArt = { id, ...stamp(right - 40, headY + 52, 78, 74, (p) => {
        p.rotate(0.09);
        burst(p, 56, 52, 12, state.streak > 4 ? '#8a4fe0' : '#e5484d');
        lettering(p, 'STREAK', 0, -19, 15, '#ffffff', 4);
        lettering(p, `×${state.streak}`, 0, 5, 36, GOLD, 7);
        // One pip per move left to keep it alive
        for (let i = 0; i < STREAK_GRACE; i++) { p.beginPath(); p.roundRect(-20 + i * 14, 25, 11, 7, 2); p.fillStyle = i < left ? '#ffffff' : 'rgb(6 7 11 / .55)'; p.fill(); p.lineWidth = 2; p.strokeStyle = INK; p.stroke(); }
      }) };
      place(streakArt, right - 40, headY + 52, pop);
    }

    // Race to the best score
    const beaten = bestBefore > 0 && shownScore > bestBefore, label = beaten ? 'NEW BEST!' : bestBefore ? `BEST ${bestBefore.toLocaleString('en-US')}` : 'FIRST GAME';
    const barY = headY + 111, full = size + 16, part = bestBefore ? Math.min(1, shownScore / bestBefore) : 0;
    if (barArt?.label !== label) barArt = paintBar(label, beaten, x - 8, barY, full);
    place(barArt.back, x - 8, barY);
    if (part > 0) {
      // Uncover as much of the full bar as the score has earned
      const { c, dx, dy, h } = barArt.fill, shown = Math.max(6, barArt.w * part) - dx;
      g.drawImage(c, 0, 0, shown * dpr, c.height, x - 8 + dx, barY + dy, shown, h);
    }
    place(barArt.rim, x - 8, barY);
  }
  function paintBar(label, beaten, x, y, full) {
    const layer = (paint) => stamp(x, y, full + 4, 24, paint), track = (p) => { p.beginPath(); p.roundRect(0, 0, w, 14, [3, 6, 3, 6]); };
    g.font = `400 21px ${TITLE}`;
    const w = full - g.measureText(label).width - 22;
    return {
      label, w,
      back: layer((p) => { track(p); p.fillStyle = '#0b0e16'; p.fill(); }),
      fill: layer((p) => {
        track(p); p.clip(); p.fillStyle = GOLD; p.fillRect(0, 0, w, 14);
        p.fillStyle = '#e09a12'; p.beginPath();
        for (let d = -14; d < w; d += 14) { p.moveTo(d, 14); p.lineTo(8 + d, 0); p.lineTo(14 + d, 0); p.lineTo(6 + d, 14); }
        p.fill();
      }),
      rim: layer((p) => {
        track(p); p.lineWidth = 2.5; p.strokeStyle = LINE; p.stroke();
        p.font = `400 21px ${TITLE}`; p.textAlign = 'right'; p.textBaseline = 'middle'; p.fillStyle = beaten ? GOLD : '#ffffff'; p.fillText(label, full - 2, 8);
      }),
    };
  }

  function draw(now = performance.now()) {
    const { cell, size, x, y, shelfY, shelfH, mini } = L;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    let offX = 0, offY = 0;
    if (shake) { const t = (now - shake.at) / 260, a = shake.power * (1 - t) * dpr; offX = Math.round(Math.sin(t * 34) * a); offY = Math.round(Math.cos(t * 27) * a); }
    g.drawImage(scene, offX, offY);
    g.setTransform(dpr, 0, 0, dpr, offX, offY);

    drawHeader(now);

    const aim = drag?.aim, held = drag && !drag.pour && state.hand[drag.slot], will = aim?.will;
    if (mode === 'powered') drawCharges(now);

    const board = boardPicture();
    if (!endAt) g.drawImage(board, x, y, size, size);
    else for (let r = 0, band = board.height / N; r < N; r++) { // the board dims row by row
      g.globalAlpha = 1 - ease((now - endAt - r * 60) / 300) * 0.72;
      g.drawImage(board, 0, r * band, board.width, band, x, y + r * cell, size, cell);
    }
    if (landed) {
      g.globalAlpha = 0.75 * (1 - ease((now - landed.at) / 180)); g.fillStyle = '#ffffff';
      for (const k of landed.cells) g.fillRect(x + (k % N) * cell, y + Math.floor(k / N) * cell, cell, cell);
    }
    g.globalAlpha = 1;

    if (aim) {
      if (drag.pour) {
        const has = new Set(aim.cells);
        g.globalAlpha = 0.85;
        for (const k of aim.cells) g.drawImage(sprite(GROUT_COLOR, cell, joins((dr, dc) => (k % N) + dc >= 0 && (k % N) + dc < N && has.has(k + dr * N + dc))), x + (k % N) * cell, y + Math.floor(k / N) * cell, cell, cell);
      } else { g.globalAlpha = 0.5; piece(held, x + aim.c * cell, y + aim.r * cell, cell); }
      g.globalAlpha = 1;
      if (will.cleared.size) {
        // White for the lines, orange for whatever the powers will take with them
        const { rows, cols } = will;
        for (const k of will.cleared.keys()) {
          const inLine = rows.includes(Math.floor(k / N)) || cols.includes(k % N), tx = x + (k % N) * cell, ty = y + Math.floor(k / N) * cell;
          g.fillStyle = inLine ? 'rgb(255 255 255 / .22)' : 'rgb(120 20 0 / .55)'; g.fillRect(tx, ty, cell, cell);
          if (!inLine) { g.strokeStyle = EMBER; g.lineWidth = 3; g.strokeRect(tx + 2.5, ty + 2.5, cell - 5, cell - 5); }
        }
        g.strokeStyle = SKY; g.lineWidth = 4; g.lineJoin = 'round';
        // Neighbouring lines share one outline
        const runs = (list) => list.reduce((out, v) => { const last = out.at(-1); if (last && last[0] + last[1] === v) last[1]++; else out.push([v, 1]); return out; }, []);
        for (const [r, n] of runs(will.rows)) g.strokeRect(x - 2, y + r * cell, size + 4, cell * n);
        for (const [c, n] of runs(will.cols)) g.strokeRect(x + c * cell, y - 2, cell * n, size + 4);
      }
    }
    if (!learned && !drag) caption(g, 'DRAG A PIECE UP HERE', x + size / 2, y + size / 2, 23, -0.05);

    for (const f of fades) {
      const t = (now - f.at) / 260, s = t < 0 ? cell : cell * (1 - ease(t) * 0.85), fx = x + (f.k % N) * cell + (cell - s) / 2, fy = y + Math.floor(f.k / N) * cell + (cell - s) / 2;
      g.globalAlpha = t < 0 ? 1 : 1 - t;
      g.drawImage(sprite(f.color, cell, 0), fx, fy, s, s);
    }
    for (const p of chips) {
      const t = (now - p.at) / 620;
      if (t < 0) continue;
      const turn = p.spin * t, cos = Math.cos(turn) * p.s * dpr, sin = Math.sin(turn) * p.s * dpr;
      g.globalAlpha = 1 - t;
      g.setTransform(cos, sin, -sin, cos, offX + (p.x + p.vx * t) * dpr, offY + (p.y + p.vy * t + 190 * t * t) * dpr);
      g.drawImage(shard(p.color), -1.2, -1.2, 2.4, 2.4);
    }
    g.setTransform(dpr, 0, 0, dpr, offX, offY);
    g.globalAlpha = 1;
    for (const b of blasts) if (now >= b.at) drawBlast(b, (now - b.at) / b.life);

    const canGo = placeable();
    state.hand.forEach((p, i) => {
      if (!p || drag?.slot === i || returning?.slot === i) return;
      const shape = SHAPES[p.shape], rise = ease((now - dealtAt - i * 70) / 240), home = homeOf(i, shape);
      g.globalAlpha = rise * (canGo[i] ? 1 : 0.35);
      piece(p, home.x, snap(home.y + (1 - rise) * 24), mini);
      g.globalAlpha = 1;
    });

    if (returning) {
      const t = ease((now - returning.at) / 170);
      if (returning.pour) dollop(returning.x + (wellX(state.charges - 1) - returning.x) * t, returning.y + (L.stripY + 18 - returning.y) * t, cell + (26 - cell) * t);
      else {
        const p = state.hand[returning.slot], home = homeOf(returning.slot, SHAPES[p.shape]);
        piece(p, returning.x + (home.x - returning.x) * t, returning.y + (home.y - returning.y) * t, cell, cell + (mini - cell) * t);
      }
    }

    for (const n of notes) {
      const t = (now - n.at) / n.life;
      if (t < 0) continue;
      const pop = calm ? 1 : Math.min(1, t * 10) * (1 + 0.22 * Math.sin(Math.PI * Math.min(1, t * 5)));
      if (pop < 0.001) continue; // nothing to see yet, and the frame a piece lands in is busy enough
      if (!n.art) paintNote(n);
      const still = Math.abs(pop - 1) < 0.001, cy = n.y - ease(t) * n.drift;
      g.globalAlpha = t < 0.78 ? 1 : Math.max(0, (1 - t) / 0.22);
      place(n.art, n.cx, still ? snap(cy) : cy, still ? 1 : pop);
      if (n.call && t > 0.22) place(n.callArt ||= paintCall(n), n.cx, still ? snap(cy) : cy, still ? 1 : pop);
    }
    g.globalAlpha = 1;

    // Whatever is being dragged goes on top, so a popup never hides it.
    // Over a gap, the dollop hangs back toward the finger so the fill stays in view
    if (drag?.pour) dollop(drag.x, drag.y + (aim ? cell * 0.95 : 0), aim ? cell * 0.6 : cell);
    else if (drag) piece(held, snap(drag.x), snap(drag.y), cell, cell, true);
  }
  function paintNote(n) {
    g.font = `400 ${n.size}px ${TITLE}`;
    if (n.tag) { // a clean fit: just a small label over the piece
      const half = g.measureText(n.tag).width / 2 + n.size * 0.6;
      n.cx = snap(Math.min(W - half - 4, Math.max(half + 4, n.x))); n.drift = 16;
      n.art = stamp(n.cx, 0, half + 12, n.size + half * 0.06 + 10, (p) => caption(p, n.tag, 0, 0, n.size, -0.05, n.fill));
      return;
    }
    const reach = g.measureText(n.word).width / 2 + n.size * 0.95, edge = reach * 1.12, tall = n.size * 1.6;
    n.cx = snap(edge * 2 > W ? W / 2 : Math.min(W - edge, Math.max(edge, n.x))); n.drift = 14;
    n.art = stamp(n.cx, 0, edge + tall * 0.1 + 16, tall * 1.12 + edge * 0.1 + 16, (p) => {
      p.rotate(-0.09);
      burst(p, reach, tall, 14, n.fill);
      lettering(p, n.word, 0, -n.size * 0.24, n.size);
      lettering(p, n.points, 0, n.size * 0.62, n.size * 0.68, GOLD);
    });
  }
  function paintCall(n) {
    g.font = `400 ${n.size * 0.62}px ${TITLE}`;
    const half = g.measureText(n.call).width / 2 + n.size;
    return stamp(n.cx, 0, half + 12, n.size * 2.2 + half * 0.1 + 8, (p) => { p.rotate(-0.09); caption(p, n.call, 0, n.size * 1.5, n.size * 0.62, 0.05); });
  }
  // A scrap of broken tile, in a square from -1.2 to 1.2
  function shard(color) {
    if (!shardArt.has(color)) {
      const s = L.cell * 0.16, [c, p] = sheet(s * 2.4, s * 2.4);
      p.scale(c.width / dpr / 2.4, c.height / dpr / 2.4); p.translate(1.2, 1.2);
      p.fillStyle = color; p.beginPath(); p.moveTo(-1, -0.6); p.lineTo(1, -0.2); p.lineTo(-0.2, 1); p.fill();
      shardArt.set(color, c);
    }
    return shardArt.get(color);
  }
  // Charges still in flight, in hand or on their way back are not in their wells
  function drawCharges(now) {
    const away = blasts.filter((b) => b.power === POWER.GROUT && !b.spare).length + (drag?.pour || returning?.pour ? 1 : 0);
    for (let i = 0; i < state.charges - away; i++) dollop(wellX(i), L.stripY + 18, 26);
    const room = L.x + L.size - wellX(MAX_CHARGES - 1) - 28;
    const stuck = !state.over && state.charges && !placeable().includes(true);
    const hint = stuck ? 'NO ROOM? USE GROUT!' : state.charges ? 'DRAG ONTO A GAP' : '';
    if (!hint || room < 80 || endAt) return;
    if (hintArt?.hint !== hint) {
      const [c, p] = sheet(room + 8, 32);
      let size = 19;
      do p.font = `400 ${size}px ${TITLE}`; while (p.measureText(hint).width > room && --size > 11);
      p.textAlign = 'right'; p.textBaseline = 'middle'; p.fillStyle = stuck ? GOLD : '#8f9bb0'; p.fillText(hint, room + 4, 16);
      hintArt = { hint, c };
    }
    g.drawImage(hintArt.c, L.x + L.size - room, L.stripY + 4, room + 8, 32);
  }

  const middle = (k) => [L.x + ((k % N) + 0.5) * L.cell, L.y + (Math.floor(k / N) + 0.5) * L.cell];
  function drawBlast(b, t) {
    const { cell, x, y, size } = L, [bx, by] = middle(b.k);
    g.save();
    if (b.power === POWER.BOMB) {
      const s = cell * (0.7 + 1.35 * ease(t * 1.6));
      g.globalAlpha = Math.min(1, (1 - t) * 1.8); g.translate(bx, by); g.rotate(t * 0.25);
      burst(g, s, s, 11, '#ff5a1f'); burst(g, s * 0.62, s * 0.62, 9, '#ffe14d');
    } else if (b.power === POWER.ROCKET) {
      const go = ease(t * 2), wide = cell * 0.82 * (1 - t);
      for (const [color, w] of [['#e5484d', wide], [GOLD, wide * 0.62], ['#ffffff', wide * 0.26]]) {
        g.fillStyle = color;
        g.fillRect(bx - (bx - x) * go, by - w / 2, size * go, w); g.fillRect(bx - w / 2, by - (by - y) * go, w, size * go);
      }
    } else if (b.power === POWER.ZAP) {
      g.globalAlpha = Math.min(1, (1 - t) * 2); g.lineJoin = 'miter';
      for (const [color, w] of [[INK, 9], ['#fff04d', 5], ['#ffffff', 2]]) {
        g.strokeStyle = color; g.lineWidth = w; g.beginPath();
        for (const k of b.cells) {
          const [ex, ey] = middle(k), dx = ex - bx, dy = ey - by, d = Math.hypot(dx, dy) || 1, steps = Math.max(2, Math.round(d / cell));
          g.moveTo(bx, by);
          for (let i = 1; i <= steps; i++) { const off = i === steps ? 0 : (((k * 7 + i * 13) % 5) - 2) * cell * 0.13; g.lineTo(bx + (dx * i) / steps - (dy / d) * off, by + (dy * i) / steps + (dx / d) * off); }
        }
        g.stroke();
      }
    } else {
      // Grout flies to its well, or up to the score when there is no room for it
      const go = t * t * (3 - 2 * t), tx = b.spare ? x + 60 : wellX(b.well), ty = b.spare ? L.headY + 56 : L.stripY + 18;
      dollop(bx + (tx - bx) * go, by + (ty - by) * go - Math.sin(Math.PI * go) * cell * 1.2, cell + (26 - cell) * go);
    }
    g.restore();
  }

  function homeOf(i, shape) {
    const mid = L.x - 8 + L.slotW * (i + 0.5) + [-2.5, 0, 2.5][i];
    return { x: snap(mid - (shape.w * L.mini) / 2), y: snap(L.shelfY + L.shelfH / 2 - (shape.h * L.mini) / 2) };
  }

  // ---- The same information as text, for screen readers ----
  function words() {
    const left = STREAK_GRACE - state.idle;
    $('score').textContent = `Score ${state.score.toLocaleString('en-US')}`;
    $('best').textContent = `Best ${state.best.toLocaleString('en-US')}`;
    const charges = mode === 'powered' ? ` ${state.charges} of ${MAX_CHARGES} grout charges.` : '';
    $('status').textContent = (state.streak > 1 ? `Streak ${state.streak}, ${left} ${left === 1 ? 'move' : 'moves'} to keep it` : learned ? '' : 'Drag a piece onto the board') + charges;
    redraw();
  }

  // ---- Dragging ----
  function aimAt(px, py, shape) {
    const fx = (px - L.x) / L.cell, fy = (py - L.y) / L.cell;
    let found = null, near = 0.95;
    for (let r = Math.floor(fy) - 1; r <= fy + 2; r++)
      for (let c = Math.floor(fx) - 1; c <= fx + 2; c++) {
        const d = Math.hypot(r - fy, c - fx);
        if (d < near && Core.canPlace(state.grid, shape, r, c)) { near = d; found = { r, c }; }
      }
    return found;
  }
  // The empty square nearest the dollop, and the shape grout would take there
  function gapNear(px, py) {
    let found = -1, near = L.cell * 1.1;
    for (let k = 0; k < N * N; k++) {
      if (state.grid[k]) continue;
      const [mx, my] = middle(k), d = Math.hypot(mx - px, my - py);
      if (d < near) { near = d; found = k; }
    }
    if (found < 0) return null;
    return drag.aim?.k === found ? drag.aim : { k: found, cells: Core.gapAt(state.grid, found) };
  }

  // How far a dragged piece floats above a finger, in cells. The gap also grows by REACH for every cell the
  // finger moves up, so a thumb near the tray can place pieces in the top rows without stretching.
  const LIFT = 2.5, POUR_LIFT = 1.5, REACH = 0.4;
  function moveTo(e) {
    const was = drag.aim, lift = e.pointerType === 'mouse' ? 0.3 : (drag.pour ? POUR_LIFT : LIFT) + (REACH * Math.max(0, drag.from - e.clientY)) / L.cell;
    if (drag.pour) {
      drag.x = e.clientX; drag.y = e.clientY - (0.5 + lift) * L.cell;
      drag.aim = gapNear(drag.x, drag.y);
    } else {
      const shape = SHAPES[state.hand[drag.slot].shape];
      drag.x = e.clientX - (shape.w * L.cell) / 2;
      drag.y = e.clientY - (shape.h + lift) * L.cell;
      drag.aim = aimAt(drag.x, drag.y, shape);
    }
    const { aim } = drag;
    if (aim && (was?.r !== aim.r || was?.c !== aim.c || was?.k !== aim.k)) buzz(4);
    if (aim) aim.will ??= Core.preview(state.grid, drag.pour ? Core.pourTiles(aim.cells) : Core.pieceTiles(state.hand[drag.slot], aim.r, aim.c));
    redraw();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (drag || state.over || e.button) return;
    const pour = mode === 'powered' && e.clientY > L.stripY - 10 && e.clientY < L.stripY + 46;
    if (pour ? !state.charges : e.clientY < L.shelfY - 12) return;
    const slot = Math.floor((e.clientX - L.x + 8) / L.slotW);
    if (!pour && !state.hand[slot]) return;
    returning = null;
    drag = { pour, slot: pour ? -1 : slot, id: e.pointerId, from: e.clientY };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    Sound.play('lift');
    moveTo(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (drag?.id === e.pointerId) moveTo(e); });
  canvas.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    moveTo(e);
    const { pour, slot, aim } = drag;
    if (!aim) return putBack(true);
    drag = null;
    if (pour) settle(Core.pour(state, aim.k), true);
    else settle(Core.play(state, slot, aim.r, aim.c));
  });
  canvas.addEventListener('pointercancel', (e) => { if (drag?.id === e.pointerId) putBack(false); });

  function putBack(audible) {
    if (!drag) return;
    returning = { pour: drag.pour, slot: drag.slot, x: drag.x, y: drag.y, at: performance.now() };
    drag = null;
    if (audible) Sound.play('back');
    redraw();
  }

  const HITS = [null, ['POW!', BLUE], ['WHAM!', '#e5484d'], ['KRAKK!', '#8a4fe0'], ['KABOOM!', '#e0457f']];
  // Streaks worth shouting about: 3, 5, 8, then every fifth after that. [caption, spoken line]
  const callout = (streak) => (streak === 3 ? ["CRUSHIN' IT!", 'crushin'] : streak === 5 ? ['RADICAL!', 'radical'] : streak >= 8 && (streak - 8) % 5 === 0 ? ['UNSTOPPABLE!', 'unstoppable'] : null);
  const PRAISE = [null, ['awesome', 'sick', 'whoa'], ['nice', 'sick', 'awesome'], ['gnarly', 'whoa'], ['epic', 'gnarly']];
  let lastSaid = '';
  // Bigger clears always get a comment; single lines only now and then. Never the same line twice running.
  function praise(lines) {
    if (lines === 1 && Math.random() > 0.35) return null;
    const fresh = PRAISE[Math.min(lines, 4)].filter((name) => name !== lastSaid);
    return fresh[Math.floor(Math.random() * fresh.length)];
  }
  function announce(name, delay) {
    if (!name) return;
    lastSaid = name;
    Sound.say(name, delay);
  }

  const POWER_WORDS = { [POWER.BOMB]: ['BOOM!', '#f0501a'], [POWER.GROUT]: ['SPLAT!', BLUE], [POWER.ROCKET]: ['WHOOSH!', '#e5484d'], [POWER.ZAP]: ['ZZZAP!', '#8a4fe0'] };
  const POWER_SOUNDS = { [POWER.BOMB]: 'boom', [POWER.GROUT]: 'splat', [POWER.ROCKET]: 'whoosh', [POWER.ZAP]: 'zap' };

  // How long each popup stays up, in ms. Kept short: they sit over the board while the next move is being lined up.
  const LIFE = { word: 700, called: 1050, swept: 1400, clean: 600 };

  function settle(turn, poured = false) {
    const now = performance.now(), { cell, x, y, size } = L, hadStreak = state.streak;
    state = turn.state;
    learned = true;
    landed = { cells: turn.cells.filter((k) => state.grid[k]), at: now };
    const flawless = state.clean >= CLEAN_CAP, cleanTag = turn.bonus && `${flawless ? 'FLAWLESS' : state.clean > 1 ? `CLEAN ×${state.clean}` : 'CLEAN'} +${turn.bonus}`;
    if (turn.dealt) dealtAt = now + (turn.lines ? 160 : 40);
    Sound.play(poured ? 'pour' : 'set');
    buzz(turn.fired.length ? 90 : turn.lines ? 30 + 15 * Math.min(turn.lines, 4) : 12);

    if (turn.lines) {
      streakAt = now;
      if (!calm) shake = { at: now, power: 2 + Math.min(turn.lines + turn.fired.length, 5) * 1.6 };
      const mid = turn.cells.reduce((a, k) => [a[0] + (k % N) / turn.cells.length, a[1] + Math.floor(k / N) / turn.cells.length], [0, 0]);
      const spread = (k, [c, r]) => (calm ? 0 : Math.hypot((k % N) - c, Math.floor(k / N) - r) * 32);
      // Lines ripple out from the piece; each power then goes off in turn and takes its own squares
      const when = new Map(), hitBy = new Set(turn.fired.flatMap((f) => f.cells)), heard = new Set();
      for (const k of turn.cleared.keys()) if (!hitBy.has(k)) when.set(k, spread(k, mid));
      let well = state.charges - turn.fired.filter((f) => f.power === POWER.GROUT).length + turn.spare, groutLeft = MAX_CHARGES - well;
      for (const { k, power, cells, wave } of turn.fired) {
        const at = when.get(k) + (calm ? 0 : 130), from = [k % N, Math.floor(k / N)];
        for (const j of cells) when.set(j, at + spread(j, from));
        const spare = power === POWER.GROUT && groutLeft-- <= 0;
        blasts.push({ k, power, cells, at: now + at, life: calm && power !== POWER.GROUT ? 200 : power === POWER.GROUT ? 640 : 460, spare, well: power === POWER.GROUT && !spare ? well++ : 0 });
        if (!heard.has(`${power}${wave}`)) Sound.play(POWER_SOUNDS[power], { delay: at / 1000 });
        heard.add(`${power}${wave}`);
      }
      for (const [k, value] of turn.cleared) {
        const c = k % N, r = Math.floor(k / N), at = now + when.get(k), color = colorOf(value);
        fades.push({ k, color: value, at });
        if (!calm) for (let i = 0; i < 4; i++) chips.push({ at: at + 40, color: i % 3 ? PAINT[color][0] : '#ffffff', x: x + (c + Math.random()) * cell, y: y + (r + Math.random()) * cell, vx: (Math.random() - 0.5) * 170, vy: -30 - Math.random() * 110, spin: (Math.random() - 0.5) * 12, s: cell * (0.07 + Math.random() * 0.09) });
      }
      const chain = turn.fired.some((f) => f.wave), star = turn.fired.find((f) => f.power !== POWER.GROUT) || turn.fired[0], grout = turn.fired.some((f) => f.power === POWER.GROUT);
      const said = callout(state.streak), call = said || (chain ? [`CHAIN ×${turn.fired.length}!`, 'righteous'] : turn.spare ? ['GROUT FULL: BONUS!'] : grout ? ['+1 GROUT'] : cleanTag ? [cleanTag] : null);
      const [word, fill] = star && turn.lines < 3 ? POWER_WORDS[star.power] : HITS[Math.min(turn.lines, 4)], big = 38 + Math.min(turn.lines, 4) * 4, points = `+${turn.gained.toLocaleString('en-US')}`;
      const keep = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      if (turn.swept) notes = [{ word: 'SPOTLESS!', points, x: W / 2, y: y + size / 2, size: 50, fill: '#e5484d', at: now, life: LIFE.swept, call: `FULL CLEAR +${Core.BOARD_BONUS}` }];
      else notes = [{ word, points, x: x + (mid[0] + 0.5) * cell, y: keep(y + (mid[1] + 0.5) * cell, y + 60, y + size - 50), size: big, fill, at: now, life: call ? LIFE.called : LIFE.word, call: call?.[0] }];
      Sound.play('clear', { lines: turn.lines, streak: state.streak, swept: turn.swept });
      if (turn.swept) Sound.play('sweep');
      announce(turn.swept ? 'righteous' : call?.[1] || praise(turn.lines + turn.fired.length), turn.swept ? 0.7 : 0.3);
    } else {
      notes = []; // the last move's popup must not hang over this one
      if (cleanTag) {
        const col = turn.cells.reduce((sum, k) => sum + (k % N) + 0.5, 0) / turn.cells.length, top = Math.floor(Math.min(...turn.cells) / N);
        notes = [{ tag: cleanTag, x: x + col * cell, y: Math.max(y + 16, y + top * cell - 4), size: flawless ? 24 : 20, fill: flawless ? GOLD : '#ffffff', at: now, life: LIFE.clean }];
        if (state.clean === CLEAN_CAP) announce('nice', 0.25);
      }
      if (hadStreak > 1 && !state.streak) Sound.play('lost');
      else if (cleanTag) Sound.play('clean', { run: Math.min(state.clean, CLEAN_CAP) });
    }
    save();
    words();
    if (state.over) finish(turn.lines ? 900 + (turn.fired.at(-1)?.wave ?? 0) * 200 : 250);
  }

  // ---- Start, finish, menus ----
  function finish(delay) {
    const run = state;
    setTimeout(() => {
      if (state !== run) return;
      endAt = performance.now();
      const record = state.score > bestBefore;
      Sound.play(record ? 'record' : 'end');
      announce(record ? 'gamer' : 'bummer', record ? 1.5 : 0.9);
      redraw();
      setTimeout(() => {
        if (state !== run) return;
        for (const id of ['guide', 'modes', 'menu']) $(id).close();
        $('endTitle').textContent = record ? 'New best score!' : 'No room left!';
        $('endNote').textContent = record ? (bestBefore ? `Your old best was ${bestBefore.toLocaleString('en-US')}.` : 'That’s the one to beat.') : `Your best is ${state.best.toLocaleString('en-US')}.`;
        $('endLines').textContent = state.lines.toLocaleString('en-US');
        $('endClean').textContent = state.cleanFits.toLocaleString('en-US');
        $('endStreak').textContent = state.topStreak > 1 ? `×${state.topStreak}` : 'None';
        if (!$('ending').open) $('ending').showModal();
        const art = $('finalArt'), w = art.clientWidth, h = art.clientHeight, p = art.getContext('2d'), text = state.score.toLocaleString('en-US');
        art.width = w * dpr; art.height = h * dpr; p.scale(dpr, dpr);
        art.setAttribute('aria-label', `Score ${text}`);
        number(p, text, 8, h / 2, 84, w - 24);
      }, 950);
    }, delay);
  }

  const closeAll = () => { for (const id of ['guide', 'modes', 'menu', 'ending']) $(id).close(); };
  function fresh() {
    drag = returning = landed = shake = null; fades = []; chips = []; notes = []; blasts = []; hops = []; endAt = 0;
    dealtAt = performance.now();
    save(); words();
  }
  function restart() {
    closeAll();
    bestBefore = state.best;
    state = Core.newGame(state.best, Math.random, mode);
    fresh();
  }

  // Leaves the current game where it is and picks up the other mode's.
  function pickMode(next) {
    if (next === mode) { if (state.over) restart(); else closeAll(); }
    else {
      closeAll();
      runs[mode] = { state, bestBefore };
      mode = next; ({ state, bestBefore } = runs[mode]);
      if (state.over) { bestBefore = state.best; state = Core.newGame(state.best, Math.random, mode); }
      shownScore = state.score; shownText = '';
      fresh(); layout();
    }
    if (mode === 'powered' && !metPowers) showGuide();
  }
  function showModes() {
    runs[mode] = { state, bestBefore };
    for (const name of ['classic', 'powered']) {
      const { state: run } = runs[name], card = $(`${name}Mode`), playing = run.score && !run.over;
      card.setAttribute('aria-pressed', name === mode);
      card.querySelector('small').textContent = [run.best ? `Best ${run.best.toLocaleString('en-US')}` : 'Not played yet', playing && `game on: ${run.score.toLocaleString('en-US')}`].filter(Boolean).join(' · ');
    }
    $('modes').showModal();
  }
  function showGuide() {
    metPowers = true; save();
    $('guide').showModal();
    for (const art of $('guide').querySelectorAll('canvas')) {
      const p = art.getContext('2d');
      art.width = art.height = 46 * dpr;
      p.drawImage(sprite(tile(5, +art.dataset.power), 46, 0), 0, 0, art.width, art.height);
    }
  }

  let sure = false;
  function labels() {
    $('restart').firstElementChild.textContent = sure ? 'Tap again to lose this game' : 'Start over';
    $('mode').querySelector('[data-value]').textContent = mode === 'powered' ? 'Powered' : 'Classic';
    $('rules').hidden = mode === 'powered'; $('powers').hidden = mode !== 'powered';
    $('sound').querySelector('[data-value]').textContent = settings.sound ? 'On' : 'Off';
    $('music').querySelector('[data-value]').textContent = settings.music ? 'On' : 'Off';
    $('voice').querySelector('[data-value]').textContent = settings.voice ? 'On' : 'Off';
    $('buzz').querySelector('[data-value]').textContent = settings.buzz ? 'On' : 'Off';
  }
  $('menuButton').onclick = () => { putBack(false); sure = false; labels(); Sound.play('tap'); $('menu').showModal(); };
  $('resume').onclick = () => { Sound.play('tap'); $('menu').close(); };
  $('mode').onclick = $('endMode').onclick = () => { Sound.play('tap'); showModes(); };
  $('classicMode').onclick = () => { Sound.play('tap'); pickMode('classic'); };
  $('poweredMode').onclick = () => { Sound.play('tap'); pickMode('powered'); };
  $('powers').onclick = () => { Sound.play('tap'); showGuide(); };
  $('gotIt').onclick = () => { Sound.play('tap'); $('guide').close(); };
  $('sound').onclick = () => { Sound.on = settings.sound = !settings.sound; labels(); save(); Sound.play('set'); };
  $('music').onclick = () => { settings.music = !settings.music; Sound.music(settings.music); labels(); save(); Sound.play('tap'); };
  $('voice').onclick = () => { Sound.voiceOn = settings.voice = !settings.voice; labels(); save(); Sound.play('tap'); Sound.say('awesome', 0.05); };
  $('buzz').onclick = () => { settings.buzz = !settings.buzz; labels(); save(); Sound.play('tap'); buzz(20); };
  // One stray tap must not throw away a run.
  $('restart').onclick = () => {
    Sound.play('tap');
    if (sure || !state.score) return restart();
    sure = true; labels();
  };
  $('again').onclick = () => { Sound.play('tap'); restart(); };
  // Only its buttons may leave the game over screen. Browsers let a second Esc through, so put it back.
  $('ending').addEventListener('cancel', (e) => e.preventDefault());
  $('ending').addEventListener('close', () => { if (state.over && !$('ending').open) $('ending').showModal(); });

  // Called by the Android back button. Returns true if there was something to close.
  window.goBack = () => { const top = ['guide', 'modes', 'menu'].find((id) => $(id).open); if (top) $(top).close(); return !!top; };

  addEventListener('resize', () => { putBack(false); layout(); });
  layout(); words();
  // Lettering is cached as pictures, so repaint once the real font is ready.
  document.fonts.load(`40px Bangers`).then(() => {
    layout();
    // Paint the digits while nothing is happening, so the score never has to stop for one mid-move
    const digits = [...'0123456789,'], next = () => { if (digits.length) { glyph(digits.pop(), 74); later(next); } };
    const later = window.requestIdleCallback || ((job) => setTimeout(job, 30));
    later(next);
  }, () => {});
  if (state.over) finish(100);
})();
