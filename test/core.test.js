const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../www/core.js');
const { N, SHAPES } = Core;

const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const game = (over = {}) => ({ ...Core.newGame(0, seeded(1)), ...over });
const DOT = { shape: 0, color: 2 };
const gridWith = (cells) => { const g = Core.emptyGrid(); for (const [r, c] of cells) g[r * N + c] = 1; return g; };
const range = (n) => [...Array(n).keys()];

test('pieces cannot overlap or leave the board', () => {
  const g = gridWith([[0, 0]]);
  assert.equal(Core.canPlace(g, SHAPES[0], 0, 0), false);
  assert.equal(Core.canPlace(g, SHAPES[0], 0, 1), true);
  assert.equal(Core.canPlace(g, SHAPES[1], 0, 7), false);
  assert.equal(Core.play(game({ grid: g, hand: [DOT, DOT, null] }), 0, 0, 0), null);
});

test('a placement scores its tiles and uses up the piece', () => {
  const t = Core.play(game({ hand: [DOT, DOT, null] }), 0, 3, 3);
  assert.equal(t.gained - t.bonus, 1);
  assert.equal(t.state.hand[0], null);
  assert.equal(t.state.grid[3 * N + 3], 2);
});

test('filling a row clears it', () => {
  const grid = gridWith([...range(7).map((c) => [4, c]), [0, 0]]);
  const t = Core.play(game({ grid, hand: [DOT, DOT, null] }), 0, 4, 7);
  assert.deepEqual(t.rows, [4]);
  assert.equal(t.cleared.size, 8);
  assert.equal(t.gained - t.bonus, 1 + 10);
  assert.equal(t.state.grid.filter(Boolean).length, 1);
});

test('a crossing row and column clear together', () => {
  const grid = gridWith([...range(7).map((c) => [7, c]), ...range(7).map((r) => [r, 7]), [0, 0]]);
  const t = Core.play(game({ grid, hand: [DOT, DOT, null] }), 0, 7, 7);
  assert.equal(t.lines, 2);
  assert.equal(t.cleared.size, 15);
  assert.equal(t.gained - t.bonus, 1 + 30);
});

test('emptying the board earns the bonus', () => {
  const t = Core.play(game({ grid: gridWith(range(7).map((c) => [4, c])), hand: [DOT, DOT, null] }), 0, 4, 7);
  assert.equal(t.swept, true);
  assert.equal(t.gained - t.bonus, 1 + 10 + Core.BOARD_BONUS);
});

test('streaks multiply clears and lapse after three idle placements', () => {
  const grid = gridWith([...range(7).map((c) => [4, c]), [0, 0]]);
  let t = Core.play(game({ grid, hand: [DOT, DOT, DOT], streak: 2 }), 0, 4, 7);
  assert.equal(t.state.streak, 3);
  assert.equal(t.gained - t.bonus, 1 + 30);
  let s = { ...t.state, hand: [DOT, DOT, DOT] };
  s = Core.play(s, 0, 2, 2).state; assert.equal(s.streak, 3);
  s = Core.play(s, 1, 2, 4).state; assert.equal(s.streak, 3);
  s = Core.play(s, 2, 2, 6).state; assert.equal(s.streak, 0);
});

test('the game ends when nothing left in hand fits', () => {
  const grid = range(64).map((k) => ((Math.floor(k / N) + k) % 2 ? 1 : 0)); // checkerboard
  const t = Core.play(game({ grid, hand: [DOT, { shape: 9, color: 1 }, null] }), 0, 0, 0);
  assert.equal(t.state.over, true);
  assert.equal(Core.play(t.state, 1, 0, 0), null);
});

test('every hand dealt over many random games can be fully placed', () => {
  let hands = 0, slowest = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const rng = seeded(seed);
    let s = Core.newGame(0, rng);
    for (let turn = 0; turn < 400 && !s.over; turn++) {
      const moves = [];
      s.hand.forEach((p, i) => { if (p) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (Core.canPlace(s.grid, SHAPES[p.shape], r, c)) moves.push([i, r, c]); });
      const [i, r, c] = moves[Math.floor(rng() * moves.length)];
      const began = performance.now();
      const t = Core.play(s, i, r, c, rng);
      slowest = Math.max(slowest, performance.now() - began);
      assert.ok(t.state.score > s.score);
      assert.equal(t.state.grid.some((_, k) => k % N === 0 && t.state.grid.slice(k, k + N).every(Boolean)), false);
      s = t.state;
      if (t.dealt) { hands++; assert.ok(Core.solvable(s.grid, s.hand.map((p) => SHAPES[p.shape]), { left: 1e6 })); assert.equal(s.over, false); }
    }
  }
  assert.ok(hands > 300);
  console.log(`checked ${hands} hands; slowest move ${slowest.toFixed(1)} ms`);
});

test('a hand never repeats a colour', () => {
  const rng = seeded(9);
  for (let i = 0; i < 300; i++) assert.equal(new Set(Core.deal(Core.emptyGrid(), rng).map((p) => p.color)).size, 3);
});

test('run stats add up, and saves from before they existed still load', () => {
  const grid = gridWith([...range(7).map((c) => [7, c]), ...range(7).map((r) => [r, 7]), [0, 0]]);
  const t = Core.play(game({ grid, hand: [DOT, DOT, null], streak: 1, topStreak: 1 }), 0, 7, 7);
  assert.equal(t.state.lines, 2);
  assert.equal(t.state.topStreak, 2);
  const { lines, topStreak, ...old } = game({ score: 40, best: 90, streak: 3 });
  const back = Core.restore(old);
  assert.deepEqual([back.score, back.best, back.lines, back.topStreak], [40, 90, 0, 3]);
});

test('saved games survive a round trip and damaged ones are refused', () => {
  const s = game({ score: 40, best: 90 });
  assert.deepEqual(Core.restore(JSON.parse(JSON.stringify(s))), s);
  for (const bad of [null, {}, { ...s, charges: 1 }, { ...s, grid: [1] }, { ...s, hand: [null, null, null] }, { ...s, score: 'x' }, { ...s, hand: [{ shape: 999, color: 1 }, null, null] }])
    assert.equal(Core.restore(bad), null);
});

test('a save with a piece that does not exist is refused', () => {
  const s = Core.newGame(0, seeded(3));
  for (const shape of ['length', 'map', '3', -1, 1.5, Core.SHAPES.length])
    assert.equal(Core.restore({ ...s, hand: [{ shape, color: 1 }, null, null] }), null, String(shape));
});
