const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../www/core.js');
const { N, SHAPES, POWER, tile } = Core;

const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const range = (n) => [...Array(n).keys()];
const DOT = { shape: 0, color: 2 };
const at = (r, c) => r * N + c;
// Row 4 is one square short of full; the caller adds the rest
const board = (extra = []) => { const g = Core.emptyGrid(); for (const c of range(7)) g[at(4, c)] = 1; for (const [r, c, v = 1] of extra) g[at(r, c)] = v; return g; };
const game = (over = {}) => ({ ...Core.newGame(0, seeded(1), 'powered'), hand: [DOT, DOT, null], ...over });
const finishRow = (grid, over) => Core.play(game({ grid, ...over }), 0, 4, 7);

test('a bomb destroys the 3x3 around it, and nothing further', () => {
  const t = finishRow(board([[4, 3, tile(1, POWER.BOMB)], [3, 2], [5, 4], [2, 3], [3, 5]]));
  assert.equal(t.state.grid[at(3, 2)], 0);
  assert.equal(t.state.grid[at(5, 4)], 0);
  assert.equal(t.state.grid[at(2, 3)], 1);
  assert.equal(t.state.grid[at(3, 5)], 1);
  assert.deepEqual(t.fired.map((f) => f.power), [POWER.BOMB]);
  assert.equal(t.cleared.size, 10);
});

test('a bomb at the edge does not wrap round the board', () => {
  const t = finishRow(board([[4, 0, tile(1, POWER.BOMB)], [3, 7], [5, 7], [3, 0], [0, 0]]));
  assert.equal(t.state.grid[at(3, 0)], 0);
  assert.equal(t.state.grid[at(3, 7)], 1);
  assert.equal(t.state.grid[at(5, 7)], 1);
});

test('a rocket also clears the line crossing the one completed', () => {
  const t = finishRow(board([[4, 3, tile(1, POWER.ROCKET)], [0, 3], [7, 3], [7, 4]]));
  assert.equal(t.state.grid[at(0, 3)], 0);
  assert.equal(t.state.grid[at(7, 3)], 0);
  assert.equal(t.state.grid[at(7, 4)], 1);
  assert.equal(t.lines, 1);
});

test('a zap removes every block of its own colour only', () => {
  const t = finishRow(board([[4, 3, tile(5, POWER.ZAP)], [0, 0, 5], [7, 7, 5], [6, 6, 3]]));
  assert.equal(t.state.grid[at(0, 0)], 0);
  assert.equal(t.state.grid[at(7, 7)], 0);
  assert.equal(t.state.grid[at(6, 6)], 3);
});

test('a power caught by another power fires too', () => {
  const t = finishRow(board([[4, 3, tile(1, POWER.BOMB)], [3, 3, tile(2, POWER.ROCKET)], [3, 7], [0, 3], [0, 0]]));
  assert.equal(t.state.grid[at(3, 7)], 0);
  assert.equal(t.state.grid[at(0, 3)], 0);
  assert.equal(t.state.grid[at(0, 0)], 1);
  assert.deepEqual(t.fired.map((f) => [f.power, f.wave]), [[POWER.BOMB, 0], [POWER.ROCKET, 1]]);
});

test('a power tile does nothing until its line clears', () => {
  const t = Core.play(game({ grid: board([[0, 0, tile(1, POWER.BOMB)], [0, 1]]) }), 0, 4, 7);
  assert.equal(t.state.grid[at(0, 0)], tile(1, POWER.BOMB));
  assert.equal(t.fired.length, 0);
});

test('grout tiles add charges up to three, then pay points instead', () => {
  const grid = board([[4, 3, tile(1, POWER.GROUT)], [0, 0]]);
  const some = finishRow(grid, { charges: 2 }), full = finishRow(grid, { charges: 3 });
  assert.deepEqual([some.state.charges, some.spare], [3, 0]);
  assert.deepEqual([full.state.charges, full.spare], [3, 1]);
  assert.equal(full.gained - full.bonus - (some.gained - some.bonus), Core.SPARE_POINTS);
});

test('blocks destroyed by powers score on top of the line', () => {
  const plain = finishRow(board([[3, 3], [0, 0]])), blown = finishRow(board([[4, 3, tile(1, POWER.BOMB)], [3, 3], [0, 0]]));
  assert.equal(blown.gained - blown.bonus - (plain.gained - plain.bonus), Core.BLAST_POINTS);
});

test('grout takes the exact shape of a small gap', () => {
  const grid = Core.emptyGrid().map(() => 1), hole = [at(3, 3), at(3, 4), at(4, 4)];
  for (const k of [...hole, ...range(8).map((i) => at(i, (i + 6) % 8))]) grid[k] = 0; // a stray gap in every line, so none completes
  assert.deepEqual(Core.gapAt(grid, at(3, 3)).sort((a, b) => a - b), hole);
});

test('grout completes a line when it can reach one', () => {
  const grid = Core.emptyGrid();
  for (const c of [0, 1, 2, 6, 7]) grid[at(4, c)] = 1;
  assert.deepEqual(Core.gapAt(grid, at(4, 4)).sort((a, b) => a - b), [at(4, 3), at(4, 4), at(4, 5)]);
});

test('grout fills at most five connected empty squares, always including the one aimed at', () => {
  const rng = seeded(4);
  for (let i = 0; i < 300; i++) {
    const grid = Core.emptyGrid().map(() => (rng() < 0.55 ? 1 : 0)), empty = range(64).filter((k) => !grid[k]);
    if (!empty.length) continue;
    const k = empty[Math.floor(rng() * empty.length)], cells = Core.gapAt(grid, k), seen = new Set([k]);
    assert.ok(cells.includes(k) && cells.length <= 5 && cells.every((j) => !grid[j]) && new Set(cells).size === cells.length);
    for (let grew = true; grew;) { grew = false; for (const j of cells) if (!seen.has(j) && [...seen].some((s) => Math.abs((s % N) - (j % N)) + Math.abs(Math.floor(s / N) - Math.floor(j / N)) === 1)) { seen.add(j); grew = true; } }
    assert.equal(seen.size, cells.length);
  }
  assert.equal(Core.gapAt(board(), at(4, 0)), null);
});

test('pouring grout spends a charge, keeps the hand, and can clear lines', () => {
  const s = game({ grid: board([[0, 0]]), charges: 2, streak: 1 }), t = Core.pour(s, at(4, 7));
  assert.equal(t.state.charges, 1);
  assert.deepEqual(t.state.hand, s.hand);
  assert.equal(t.lines, 1);
  assert.equal(t.state.streak, 2);
  assert.equal(Core.pour({ ...s, charges: 0 }, at(4, 7)), null);
  assert.equal(Core.pour(s, at(4, 0)), null);
});

test('pouring grout without a clear does not use up the streak', () => {
  const t = Core.pour(game({ grid: board(), charges: 1, streak: 3, idle: 2 }), at(0, 0));
  assert.deepEqual([t.state.streak, t.state.idle], [3, 2]);
});

test('a charge keeps the game alive, and spending the last one can end it', () => {
  const checker = range(64).map((k) => ((Math.floor(k / N) + k) % 2 ? 1 : 0)), square = { shape: 9, color: 1 };
  const t = Core.play(game({ grid: checker, hand: [DOT, square, null], charges: 1 }), 0, 0, 0);
  assert.equal(t.state.over, false);
  assert.equal(Core.pour(t.state, at(0, 2)).state.over, true);
});

test('classic games never contain powers', () => {
  const rng = seeded(3);
  for (let i = 0; i < 200; i++) assert.ok(Core.deal(Core.emptyGrid(), rng).every((p) => !p.power));
  const s = { ...Core.newGame(0, rng), hand: [DOT, null, null], charges: 1 };
  assert.equal(Core.pour(s, 0), null);
});

test('powered games play through: legal deals, limits respected, saves reload', () => {
  let powered = 0, hands = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const rng = seeded(seed);
    let s = Core.newGame(0, rng, 'powered');
    for (let turn = 0; turn < 300 && !s.over; turn++) {
      const moves = [];
      s.hand.forEach((p, i) => { if (p) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (Core.canPlace(s.grid, SHAPES[p.shape], r, c)) moves.push([i, r, c]); });
      const t = moves.length ? Core.play(s, ...moves[Math.floor(rng() * moves.length)], rng) : Core.pour(s, s.grid.indexOf(0), rng);
      s = t.state;
      if (t.dealt) { hands++; if (s.hand.some((p) => p.power)) powered++; assert.ok(s.hand.some((p) => Core.fitsAnywhere(s.grid, SHAPES[p.shape]))); }
      assert.ok(s.charges >= 0 && s.charges <= Core.MAX_CHARGES);
      assert.ok(s.grid.filter((v) => v >> 3).length <= Core.MAX_POWERS);
      assert.deepEqual(Core.restore(JSON.parse(JSON.stringify(s))), s);
    }
  }
  assert.ok(powered / hands > 0.2 && powered / hands < 0.8, `${powered}/${hands}`);
});

test('damaged powered saves are refused', () => {
  const s = game(), put = (v) => { const g = s.grid.slice(); g[5] = v; return { ...s, grid: g }; };
  assert.ok(Core.restore(put(tile(6, 4))));
  assert.ok(Core.restore(put(Core.GROUT_COLOR)));
  for (const bad of [put(tile(1, 5)), put(tile(0, 2)), put(tile(Core.GROUT_COLOR, 1)), { ...s, charges: 9 }, { ...s, mode: 'x' }, { ...s, hand: [{ ...DOT, power: 1, at: 4 }, null, null] }, { ...put(tile(1, 1)), mode: 'classic' }])
    assert.equal(Core.restore(bad), null);
});
