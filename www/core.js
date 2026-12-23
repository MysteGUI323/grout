/* Grout: game rules only. No drawing, no sound, no storage. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const N = 8;
  const COLORS = 6;
  const STREAK_GRACE = 3; // placements without a clear before a streak ends
  const BOARD_BONUS = 200;
  const CLEAN_POINTS = 3, CLEAN_CAP = 5; // a clean fit pays this times the length of the run, up to the cap

  // Games heat up over their first lines: pieces get bigger, planned routes get rarer and use fewer tiny pieces,
  // and in powered mode power tiles get a little rarer.
  const HEAT_LINES = { classic: 60, powered: 40 }, HEAT_SIZE = 1.3;
  const between = ([cold, hot], heat) => cold + (hot - cold) * heat;
  const ROUTE_CHANCE = [1, 0.7]; // how often a hand is planned as a route to an empty board, cold and hot
  // Full clears should stay special. Hands that can finish one are only dealt some of the time, and never planned
  // until this many lines after the last one. Longer routes still are, because they help dig out a messy board.
  const FINISH_CHANCE = 0.65, CLEAR_REST = 25;

  // ---- Powered mode ----
  // A square holds a colour (1-6, or 7 for poured grout) plus 8 x its power, if any.
  const POWER = { BOMB: 1, GROUT: 2, ROCKET: 3, ZAP: 4 };
  const POWER_WEIGHTS = [[POWER.BOMB, 3], [POWER.GROUT, 3], [POWER.ROCKET, 2], [POWER.ZAP, 2]];
  const GROUT_COLOR = 7;
  const POWER_CHANCE = [0.6, 0.35]; // how often a new hand carries a power tile, cold and hot
  const MAX_POWERS = 4; // most power tiles in play at once
  const MAX_CHARGES = 3, POUR_SIZE = 5;
  const BLAST_POINTS = 2; // per block a power destroys, times the streak
  const SPARE_POINTS = 50; // for a grout charge there is no room to keep
  const tile = (color, power = 0) => color + 8 * power;
  const colorOf = (v) => v & 7, powerOf = (v) => v >> 3;

  // [weight, rows]
  const SHAPES = [
    [2, ['#']],
    [3, ['##']], [3, ['#', '#']],
    [4, ['###']], [4, ['#', '#', '#']],
    [3, ['####']], [3, ['#', '#', '#', '#']],
    [2, ['#####']], [2, ['#', '#', '#', '#', '#']],
    [6, ['##', '##']],
    [3, ['###', '###']], [3, ['##', '##', '##']],
    [2, ['###', '###', '###']],
    [2, ['#.', '##']], [2, ['.#', '##']], [2, ['##', '#.']], [2, ['##', '.#']],
    [2, ['#..', '###']], [2, ['..#', '###']], [2, ['###', '#..']], [2, ['###', '..#']],
    [2, ['#.', '#.', '##']], [2, ['.#', '.#', '##']], [2, ['##', '#.', '#.']], [2, ['##', '.#', '.#']],
    [2, ['###', '.#.']], [2, ['.#.', '###']], [2, ['#.', '##', '#.']], [2, ['.#', '##', '.#']],
    [2, ['##.', '.##']], [2, ['.##', '##.']], [2, ['#.', '##', '.#']], [2, ['.#', '##', '#.']],
    [1, ['#..', '#..', '###']], [1, ['..#', '..#', '###']], [1, ['###', '#..', '#..']], [1, ['###', '..#', '..#']],
    [1, ['#.', '.#']], [1, ['.#', '#.']],
  ].map(([weight, rows]) => {
    const cells = [];
    rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') cells.push([r, c]); }));
    return { weight, cells, h: rows.length, w: rows[0].length };
  });

  const emptyGrid = () => new Array(N * N).fill(0);

  function canPlace(grid, shape, r, c) {
    if (r < 0 || c < 0 || r + shape.h > N || c + shape.w > N) return false;
    for (const [dr, dc] of shape.cells) if (grid[(r + dr) * N + c + dc]) return false;
    return true;
  }

  function fitsAnywhere(grid, shape) {
    for (let r = 0; r + shape.h <= N; r++)
      for (let c = 0; c + shape.w <= N; c++)
        if (canPlace(grid, shape, r, c)) return true;
    return false;
  }

  function fullLines(grid) {
    const rows = [], cols = [];
    for (let i = 0; i < N; i++) {
      let row = true, col = true;
      for (let j = 0; j < N; j++) {
        if (!grid[i * N + j]) row = false;
        if (!grid[j * N + i]) col = false;
      }
      if (row) rows.push(i);
      if (col) cols.push(i);
    }
    return { rows, cols };
  }

  // The squares a power tile reaches when it goes off
  function reach(grid, k) {
    const r = Math.floor(k / N), c = k % N, cells = [];
    const power = powerOf(grid[k]);
    for (let j = 0; j < N * N; j++) {
      const jr = Math.floor(j / N), jc = j % N;
      if (power === POWER.BOMB ? Math.abs(jr - r) <= 1 && Math.abs(jc - c) <= 1
        : power === POWER.ROCKET ? jr === r || jc === c
        : power === POWER.ZAP && colorOf(grid[j]) === colorOf(grid[k])) cells.push(j);
    }
    return cells;
  }

  // Clears full lines and sets off any powers in them, which can set off others.
  function strike(grid) {
    const { rows, cols } = fullLines(grid), cleared = new Map(), fired = [], queue = [];
    const hit = (k, wave) => {
      if (!grid[k] || cleared.has(k)) return false;
      cleared.set(k, grid[k]);
      if (powerOf(grid[k])) queue.push([k, wave]);
      return true;
    };
    for (const i of rows) for (let j = 0; j < N; j++) hit(i * N + j, 0);
    for (const j of cols) for (let i = 0; i < N; i++) hit(i * N + j, 0);
    const inLines = cleared.size;
    for (let i = 0; i < queue.length; i++) {
      const [k, wave] = queue[i];
      fired.push({ k, wave, power: powerOf(grid[k]), cells: reach(grid, k).filter((j) => hit(j, wave + 1)) });
    }
    const next = grid.slice();
    for (const k of cleared.keys()) next[k] = 0;
    return { grid: next, rows, cols, cleared, fired, blasted: cleared.size - inLines };
  }

  function drop(grid, shape, r, c, color) {
    const next = grid.slice();
    for (const [dr, dc] of shape.cells) next[(r + dr) * N + c + dc] = color;
    return strike(next);
  }

  // The squares a piece would fill, and with what
  const pieceTiles = (piece, r, c) => SHAPES[piece.shape].cells.map(([dr, dc], i) => [(r + dr) * N + c + dc, tile(piece.color, piece.power && piece.at === i ? piece.power : 0)]);
  const pourTiles = (cells) => cells.map((k) => [k, GROUT_COLOR]);
  function preview(grid, tiles) {
    const next = grid.slice();
    for (const [k, v] of tiles) next[k] = v;
    return strike(next);
  }

  const beside = (k) => {
    const r = Math.floor(k / N), c = k % N;
    return [r > 0 && k - N, r < N - 1 && k + N, c > 0 && k - 1, c < N - 1 && k + 1].filter((j) => j !== false);
  };
  // The shape grout takes when poured at `k`: whatever completes most lines, or else plugs the gap most snugly.
  function gapAt(grid, k) {
    if (grid[k]) return null;
    const seen = new Set(), rowLeft = new Array(N).fill(0), colLeft = new Array(N).fill(0);
    for (let j = 0; j < N * N; j++) if (!grid[j]) { rowLeft[Math.floor(j / N)]++; colLeft[j % N]++; }
    let best = null, bestRank = null;
    const visit = (cells) => {
      const sorted = [...cells].sort((a, b) => a - b), id = sorted.join();
      if (seen.has(id)) return;
      seen.add(id);
      const row = rowLeft.slice(), col = colLeft.slice(), edge = new Set();
      let lines = 0, loose = 0;
      for (const j of cells) {
        if (!--row[Math.floor(j / N)]) lines++;
        if (!--col[j % N]) lines++;
        for (const b of beside(j)) if (!grid[b] && !cells.includes(b)) { edge.add(b); loose++; }
      }
      // More lines first. Then no spare squares if lines clear; otherwise the snuggest, fullest plug.
      const rank = lines ? [lines, -cells.length, -loose] : [0, -loose, cells.length];
      const d = bestRank ? rank.map((v, i) => v - bestRank[i]).find((v) => v) || 0 : 1;
      if (d > 0) { best = sorted; bestRank = rank; }
      if (cells.length < POUR_SIZE) for (const b of edge) visit([...cells, b]);
    };
    visit([k]);
    return best;
  }

  // How tidy a board is, higher being better: full squares cost a little, and empty ones cost more the more
  // hemmed in they are. Always playing the tidiest spot lasts far longer than playing by eye.
  const PINCH = [0, 1, 2, 3, 4].map((sides) => sides ** 1.6);
  function tidiness(grid) {
    let sum = 0;
    for (let k = 0; k < N * N; k++) {
      if (grid[k]) { sum -= 0.8; continue; }
      const r = Math.floor(k / N), c = k % N;
      sum -= PINCH[(r === 0 || !!grid[k - N]) + (r === N - 1 || !!grid[k + N]) + (c === 0 || !!grid[k - 1]) + (c === N - 1 || !!grid[k + 1])];
    }
    return sum;
  }

  // Compares a placement with everywhere else the piece could have gone. 'clean' is the best spot (or ties with
  // it), 'near' is almost as good, 'loose' is the rest, and 'forced' means there was nothing to choose between.
  // Clearing as many lines as the piece can is always clean, and clearing any at all is never loose.
  function judge(grid, piece, atR, atC) {
    const shape = SHAPES[piece.shape];
    let best = -Infinity, sum = 0, spots = 0, mine = 0, most = 0, cleared = 0;
    if (isEmpty(preview(grid, pieceTiles(piece, atR, atC)).grid)) return 'clean';
    for (let r = 0; r + shape.h <= N; r++)
      for (let c = 0; c + shape.w <= N; c++) {
        if (!canPlace(grid, shape, r, c)) continue;
        const after = preview(grid, pieceTiles(piece, r, c)), lines = after.rows.length + after.cols.length, value = tidiness(after.grid) + 4 * lines;
        best = Math.max(best, value); most = Math.max(most, lines); sum += value; spots++;
        if (r === atR && c === atC) { mine = value; cleared = lines; }
      }
    const average = sum / spots;
    if (best - average < 1e-6) return 'forced';
    const share = (mine - average) / (best - average);
    if (share > 1 - 1e-6 || (cleared && cleared === most)) return 'clean';
    return share >= 0.75 || cleared ? 'near' : 'loose';
  }

  // Can every one of these shapes be placed, in some order? Gives up after a budget.
  function solvable(grid, shapes, budget = { left: 4000 }) {
    if (!shapes.length) return true;
    for (let i = 0; i < shapes.length; i++) {
      if (shapes.indexOf(shapes[i]) !== i) continue;
      const rest = shapes.filter((_, j) => j !== i);
      for (let r = 0; r + shapes[i].h <= N; r++)
        for (let c = 0; c + shapes[i].w <= N; c++) {
          if (!canPlace(grid, shapes[i], r, c)) continue;
          if (budget.left-- <= 0) return false;
          if (solvable(drop(grid, shapes[i], r, c, 1).grid, rest, budget)) return true;
        }
    }
    return false;
  }

  function pick(pool, rng, heat = 0) {
    const weight = (i) => SHAPES[i].weight * (SHAPES[i].cells.length / 4) ** (heat * HEAT_SIZE);
    let roll = rng() * pool.reduce((sum, i) => sum + weight(i), 0);
    for (const i of pool) if ((roll -= weight(i)) < 0) return i;
    return pool[pool.length - 1];
  }

  // ---- Planning a full clear ----
  // Boards here are two 32-bit masks, squares 0-31 and 32-63. LAY[shape][k] is the piece laid with its first
  // square, in reading order, on square k.
  const maskOf = (keys) => { let lo = 0, hi = 0; for (const k of keys) { if (k < 32) lo |= 1 << k; else hi |= 1 << (k - 32); } return { lo, hi }; };
  const LAY = SHAPES.map((shape) => Array.from({ length: N * N }, (_, k) => {
    const r = Math.floor(k / N), c = (k % N) - shape.cells[0][1];
    if (c < 0 || c + shape.w > N || r + shape.h > N) return null;
    return { r, c, ...maskOf(shape.cells.map(([dr, dc]) => (r + dr) * N + c + dc)) };
  }));
  // The same thing in flat lists, for speed: [shape * 64 + k], with size 0 where the piece would run off the board
  const LAY_LO = Int32Array.from(LAY.flat(), (p) => (p ? p.lo : 0)), LAY_HI = Int32Array.from(LAY.flat(), (p) => (p ? p.hi : 0));
  const LAY_SIZE = Uint8Array.from(LAY.flat(), (p, i) => (p ? SHAPES[i >> 6].cells.length : 0));
  const BITS = Uint8Array.from({ length: 256 }, (_, i) => { let n = 0; for (; i; i &= i - 1) n++; return n; });
  const MOST = 9; // squares in the biggest piece
  const ROUTE_LOOKS = 24, ROUTE_PICKS = 6, ROUTE_WORK = 800; // how hard to look for a good route
  // How many crumbs a route of one, two or three hands may use, cold and hot: a single square counts 2, a double 1.
  // Any looser at the start and even careless games stop ending; any tighter and most boards have no route.
  const MOST_CRUMBS = [[4, 2], [6, 2], [8, 2]];

  // The fewest pieces that could possibly fill these squares: at least one for every separate clump
  function atLeast(gaps) {
    const open = new Uint8Array(N * N);
    let pieces = 0;
    for (const k of gaps) open[k] = 1;
    for (const first of gaps) {
      if (!open[first]) continue;
      const clump = [first];
      open[first] = 0;
      for (let i = 0; i < clump.length; i++) {
        const r = clump[i] >> 3, c = clump[i] & 7;
        for (let y = Math.max(0, r - 1); y <= r + 1 && y < N; y++) for (let x = Math.max(0, c - 1); x <= c + 1 && x < N; x++)
          if (open[y * N + x]) { open[y * N + x] = 0; clump.push(y * N + x); }
      }
      const { lo, hi } = maskOf(clump);
      pieces += LAY.some((lay) => lay[first] && lay[first].lo === lo && lay[first].hi === hi) ? 1 : Math.max(2, Math.ceil(clump.length / MOST));
    }
    return pieces;
  }

  // Sets of rows and columns that hold every block, fewest squares left to fill first. Fill one and the board empties.
  function covers(grid) {
    const rows = new Uint8Array(N), need = new Uint8Array(256), found = [];
    let filled = 0, used = 0;
    for (let k = 0; k < N * N; k++) if (grid[k]) { rows[k >> 3] |= 1 << (k & 7); used |= 1 << (k >> 3); filled++; }
    for (let s = 255; s >= 0; s--) { // s is the rows; need[s] the columns that must go with them
      if (s < 255) { const low = ~s & -~s; need[s] = need[s | low] | rows[31 - Math.clz32(low)]; }
      if (s & ~used) continue;
      const a = BITS[s], b = BITS[need[s]];
      found.push({ rows: s, cols: need[s], left: N * (a + b) - a * b - filled });
    }
    return found.sort((a, b) => a.left - b.left).slice(0, ROUTE_LOOKS).map((o) => {
      const gaps = [];
      for (let k = 0; k < N * N; k++) if (!grid[k] && ((o.rows >> (k >> 3)) & 1 || (o.cols >> (k & 7)) & 1)) gaps.push(k);
      return { left: o.left, atLeast: atLeast(gaps), ...maskOf(gaps) };
    });
  }

  // Splits the marked squares into at most `pieces` pieces, trying shapes in the order given
  function split(lo, hi, left, pieces, order, work, path = []) {
    if (!left) return path;
    if (left > pieces * MOST || work.left-- <= 0) return null;
    const k = lo ? 31 - Math.clz32(lo & -lo) : 63 - Math.clz32(hi & -hi);
    for (const shape of order) {
      const i = shape * 64 + k, size = LAY_SIZE[i];
      if (!size || size > left || left - size > (pieces - 1) * MOST || LAY_LO[i] & ~lo || LAY_HI[i] & ~hi) continue;
      path.push({ shape, r: LAY[shape][k].r, c: LAY[shape][k].c });
      if (split(lo & ~LAY_LO[i], hi & ~LAY_HI[i], left - size, pieces - 1, order, work, path)) return path;
      path.pop();
    }
    return null;
  }

  const shuffle = (list, rng) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const isEmpty = (grid) => grid.every((v) => !v);
  // Plays pieces in the order given and returns the board they leave, or null if one doesn't fit
  function follow(grid, steps) {
    for (const s of steps) {
      if (!canPlace(grid, SHAPES[s.shape], s.r, s.c)) return null;
      grid = preview(grid, pieceTiles({ color: 1, ...s }, s.r, s.c)).grid;
    }
    return grid;
  }

  // Pieces and spots that take a board to completely empty, in as few hands as it can find. Returns null if that
  // would take more than three hands, or too many crumbs: those make for dull hands and a game that never ends.
  function planClear(grid, rng = Math.random, heat = 0) {
    const options = covers(grid);
    for (const pieces of [3, 6, 9]) {
      const work = { left: ROUTE_WORK }, wanted = pieces === 3 ? ROUTE_PICKS : 3;
      let best = null, bestRank = -Infinity, found = 0;
      for (let round = 0; round < 4 && found < wanted && work.left > 0; round++)
        for (const o of options) {
          if (o.atLeast > pieces || o.left > pieces * MOST || found >= wanted || work.left <= 0) continue;
          const order = SHAPES.map((s, i) => [i, -Math.log(1 - rng()) / (s.weight * (s.cells.length / 4) ** (1 + heat * HEAT_SIZE))]).sort((a, b) => a[1] - b[1]).map(([i]) => i);
          const share = { left: Math.min(work.left, 150) }, before = share.left, path = split(o.lo, o.hi, o.left, pieces, order, share);
          work.left -= before - share.left + 1;
          if (!path) continue;
          for (let t = 0; t < 6; t++) {
            const end = follow(grid, shuffle(path, rng));
            if (!end || !isEmpty(end)) continue;
            const crumbs = path.reduce((sum, s) => sum + ([0, 2, 1][SHAPES[s.shape].cells.length] || 0), 0);
            if (crumbs > between(MOST_CRUMBS[pieces / 3 - 1], heat)) break;
            const rank = 1.5 * rng() - crumbs;
            found++;
            if (rank > bestRank) { best = path; bestRank = rank; }
            break;
          }
        }
      if (best) return best;
    }
    return null;
  }

  // Many hands are the start of a route to an empty board, planned afresh from wherever the last one left things.
  // Otherwise it's any three pieces that can all be placed in some order. Only a player holding a grout charge can
  // get a hand that doesn't all fit, since the charge is their way out.
  function deal(grid, rng = Math.random, mode = 'classic', lines = 0, { rest = 0, charges = 0 } = {}) {
    const all = SHAPES.map((_, i) => i), powered = mode === 'powered', heat = Math.min(1, lines / HEAT_LINES[mode]);
    const small = all.filter((i) => SHAPES[i].cells.length <= 3);
    const planned = !isEmpty(grid) && (!heat || rng() < between(ROUTE_CHANCE, heat));
    let route = (planned && planClear(grid, rng, heat)) || [];
    if (route.length && route.length <= 3 && (rest || rng() >= FINISH_CHANCE)) route = [];
    let hand = [0, 0, 0]; // three single tiles always fit
    if (route.length) hand = [0, 1, 2].map((i) => (route[i] ? route[i].shape : pick(all, rng, heat)));
    else for (let attempt = 0; attempt < 80; attempt++) {
      const pool = attempt < 50 ? all : small;
      const tryHand = [pick(pool, rng, heat), pick(pool, rng, heat), pick(pool, rng, heat)];
      if (charges ? tryHand.some((i) => fitsAnywhere(grid, SHAPES[i])) : solvable(grid, tryHand.map((i) => SHAPES[i]))) { hand = tryHand; break; }
    }
    // Three different colours, so the pieces in a hand never blur together
    const colors = Array.from({ length: COLORS }, (_, i) => i + 1);
    const pieces = hand.map((shape) => ({ shape, color: colors.splice(Math.floor(rng() * colors.length), 1)[0] }));
    if (powered && grid.filter(powerOf).length < MAX_POWERS && rng() < between(POWER_CHANCE, heat)) {
      let roll = rng() * POWER_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
      const power = POWER_WEIGHTS.find(([, w]) => (roll -= w) < 0)[0];
      const spots = shuffle(pieces.flatMap((p, i) => SHAPES[p.shape].cells.map((_, at) => ({ i, at }))), rng);
      // If this hand can empty the board, the power mustn't go off in a way that spoils it
      const spares = (s) => { const end = follow(grid, route.map((step, i) => ({ ...step, ...pieces[i], ...(i === s.i && { power, at: s.at }) }))); return end && isEmpty(end); };
      const { i, at } = (route.length && route.length <= 3 && spots.find(spares)) || spots[0];
      Object.assign(pieces[i], { power, at });
    }
    return shuffle(pieces, rng); // working out the order is the player's job
  }

  function newGame(best = 0, rng = Math.random, mode = 'classic') {
    const grid = emptyGrid();
    return { mode, grid, hand: deal(grid, rng, mode), charges: 0, score: 0, best, streak: 0, idle: 0, lines: 0, topStreak: 0, clean: 0, cleanFits: 0, rest: 0, over: false };
  }

  // A grout charge fits any gap, so holding one always leaves a move.
  const isOver = (grid, hand, charges) => !charges && !hand.some((p) => p && fitsAnywhere(grid, SHAPES[p.shape]));

  const linePoints = (lines, streak) => 10 * (lines * (lines + 1) / 2) * Math.max(1, streak);

  // Puts tiles on the board and works out everything that follows.
  function land(state, tiles, hand, charges, fit, rng) {
    const poured = fit === null;
    const { grid, rows, cols, cleared, fired, blasted } = preview(state.grid, tiles);
    const lines = rows.length + cols.length;

    let { streak, idle } = state;
    if (lines) { streak++; idle = 0; }
    else if (!poured && streak && ++idle >= STREAK_GRACE) { streak = 0; idle = 0; }

    const won = fired.filter((f) => f.power === POWER.GROUT).length, kept = Math.min(MAX_CHARGES, charges + won), spare = charges + won - kept;
    const swept = lines > 0 && grid.every((v) => !v);
    // Almost-best and forced moves keep a clean run going without paying; only a loose one ends it
    const clean = fit === 'clean' ? state.clean + 1 : fit === 'loose' ? 0 : state.clean;
    const bonus = fit === 'clean' ? CLEAN_POINTS * Math.min(CLEAN_CAP, clean) : 0;
    const gained = tiles.length + bonus + (lines ? linePoints(lines, streak) : 0) + blasted * BLAST_POINTS * Math.max(1, streak) + spare * SPARE_POINTS + (swept ? BOARD_BONUS : 0);

    const dealt = hand.every((p) => !p);
    const rest = swept ? CLEAR_REST : Math.max(0, state.rest - lines);
    if (dealt) hand = deal(grid, rng, state.mode, state.lines + lines, { rest, charges: kept });

    const score = state.score + gained;
    return {
      state: { mode: state.mode, grid, hand, charges: kept, score, best: Math.max(state.best, score), streak, idle, lines: state.lines + lines, topStreak: Math.max(state.topStreak, streak), clean, cleanFits: state.cleanFits + (fit === 'clean'), rest, over: isOver(grid, hand, kept) },
      rows, cols, cleared, fired, lines, gained, fit, bonus, spare, swept, dealt,
      cells: tiles.map(([k]) => k),
    };
  }

  // Plays one piece. Returns null if illegal, otherwise the new state and what happened.
  function play(state, slot, r, c, rng = Math.random) {
    const piece = state.hand[slot];
    if (state.over || !piece || !canPlace(state.grid, SHAPES[piece.shape], r, c)) return null;
    return land(state, pieceTiles(piece, r, c), state.hand.map((p, i) => (i === slot ? null : p)), state.charges, judge(state.grid, piece, r, c), rng);
  }

  // Spends a grout charge on the gap at square `k`. The hand and the streak's countdown are left alone.
  function pour(state, k, rng = Math.random) {
    const cells = state.mode === 'powered' && state.charges > 0 && !state.over && gapAt(state.grid, k);
    return cells ? land(state, pourTiles(cells), state.hand, state.charges - 1, null, rng) : null;
  }

  // Accepts saved data only if it is a complete, sane game.
  function restore(data) {
    const count = (v) => Number.isSafeInteger(v) && v >= 0;
    if (!data || !Array.isArray(data.grid) || data.grid.length !== N * N) return null;
    const mode = data.mode ?? 'classic', powered = mode === 'powered', charges = data.charges ?? 0;
    if (!powered && mode !== 'classic') return null;
    if (!count(charges) || charges > (powered ? MAX_CHARGES : 0)) return null;
    const power = (v) => powered && count(v) && v >= 1 && v <= POWER_WEIGHTS.length;
    const color = (v) => count(v) && v >= 1 && v <= COLORS;
    if (!data.grid.every((v) => v === 0 || color(v) || (powered && v === GROUT_COLOR) || (count(v) && power(powerOf(v)) && color(colorOf(v))))) return null;
    if (!Array.isArray(data.hand) || data.hand.length !== 3 || data.hand.every((p) => !p)) return null;
    if (!data.hand.every((p) => p === null || (p && count(p.shape) && SHAPES[p.shape] && color(p.color) && (p.power === undefined || (power(p.power) && count(p.at) && p.at < SHAPES[p.shape].cells.length))))) return null;
    if (![data.score, data.best, data.streak, data.idle].every(count)) return null;
    const { grid, hand, score, best, streak, idle } = data;
    // Saves from before run stats existed simply start counting now
    const lines = count(data.lines) ? data.lines : 0, topStreak = count(data.topStreak) ? data.topStreak : streak;
    const clean = count(data.clean) ? data.clean : 0, cleanFits = count(data.cleanFits) ? data.cleanFits : 0;
    const rest = count(data.rest) ? Math.min(CLEAR_REST, data.rest) : 0;
    return { mode, grid, hand, charges, score, best, streak, idle, lines, topStreak, clean, cleanFits, rest, over: isOver(grid, hand, charges) };
  }

  return {
    N, COLORS, SHAPES, STREAK_GRACE, BOARD_BONUS, CLEAR_REST, CLEAN_POINTS, CLEAN_CAP, POWER, GROUT_COLOR, MAX_POWERS, MAX_CHARGES, BLAST_POINTS, SPARE_POINTS,
    tile, colorOf, powerOf, emptyGrid, canPlace, fitsAnywhere, drop, pieceTiles, pourTiles, preview, fullLines, gapAt, solvable, planClear, deal, newGame, play, pour, restore, linePoints,
  };
});
