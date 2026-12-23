const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../www/core.js');
const { SHAPES, CLEAN_POINTS, CLEAN_CAP } = Core;

const shapeOf = (...rows) => SHAPES.findIndex((s) => s.h === rows.length && s.w === rows[0].length && s.cells.length === rows.join('').split('#').length - 1 && s.cells.every(([r, c]) => rows[r][c] === '#'));
const DOT = shapeOf('#'), SQUARE = shapeOf('##', '##'), BIG = shapeOf('###', '###', '###');
const state = (over) => ({ ...Core.newGame(0, () => 0.5), ...over });
const hand = (shape) => [{ shape, color: 1 }, { shape: DOT, color: 2 }, { shape: DOT, color: 3 }];
const grid = (...rows) => rows.join('').split('').map((ch) => (ch === '#' ? 1 : 0));

test('a corner is a clean fit on an empty board and the middle is not', () => {
  for (const [r, c] of [[0, 0], [0, 6], [6, 0], [6, 6]]) assert.equal(Core.play(state({ hand: hand(SQUARE) }), 0, r, c).fit, 'clean');
  const middle = Core.play(state({ hand: hand(SQUARE), clean: 3 }), 0, 3, 3);
  assert.equal(middle.fit, 'loose');
  assert.equal(middle.bonus, 0);
  assert.equal(middle.state.clean, 0);
});

test('clean fits in a row pay more, up to a cap', () => {
  const paid = [0, 1, 2, 3, 4, 5, 9].map((clean) => Core.play(state({ hand: hand(SQUARE), clean }), 0, 0, 0));
  assert.deepEqual(paid.map((t) => t.bonus), [1, 2, 3, 4, 5, 5, 5].map((n) => n * CLEAN_POINTS));
  assert.equal(CLEAN_CAP, 5);
  assert.deepEqual(paid.map((t) => t.state.clean), [1, 2, 3, 4, 5, 6, 10]);
  for (const t of paid) assert.equal(t.gained, 4 + t.bonus);
  assert.equal(paid[0].state.cleanFits, 1);
});

test('filling a hole beats leaving it', () => {
  const g = grid('........', '........', '........', '........', '........', '........', '###.####', '###.###.');
  assert.equal(Core.play(state({ grid: g, hand: hand(shapeOf('#', '#')) }), 0, 6, 3).fit, 'clean');
  assert.equal(Core.play(state({ grid: g, hand: hand(shapeOf('#', '#')) }), 0, 0, 3).fit, 'loose');
});

test('a move with no real choice neither pays nor breaks the run', () => {
  // Only one place the 3x3 can go
  const g = grid('...#.#.#', '...##.#.', '...#.#.#', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.');
  const t = Core.play(state({ grid: g, hand: hand(BIG), clean: 2 }), 0, 0, 0);
  assert.equal(t.fit, 'forced');
  assert.equal(t.bonus, 0);
  assert.equal(t.state.clean, 2);
});

test('pouring grout leaves the clean run alone', () => {
  const s = { ...Core.newGame(0, () => 0.5, 'powered'), charges: 1, clean: 4, cleanFits: 7 };
  const t = Core.pour(s, 0);
  assert.equal(t.bonus, 0);
  assert.deepEqual([t.state.clean, t.state.cleanFits], [4, 7]);
});

test('the run is saved, and older saves start it from nothing', () => {
  const s = state({ clean: 3, cleanFits: 12 });
  assert.deepEqual(Core.restore(JSON.parse(JSON.stringify(s))), { ...s, over: false });
  const { clean, cleanFits, ...old } = s;
  assert.deepEqual([Core.restore(old).clean, Core.restore(old).cleanFits], [0, 0]);
});

test('clearing a line never breaks a run, and clearing the most a piece can is always clean', () => {
  const one = grid('........', '........', '........', '........', '........', '........', '###...##', '###..###');
  const t = Core.play(state({ grid: one, hand: hand(SQUARE), clean: 2 }), 0, 6, 3);
  assert.equal(t.lines, 1);
  assert.equal(t.fit, 'clean');
  assert.equal(t.state.clean, 3);
  // Here the bar could clear two lines standing up in the last column, but clears only one lower down
  const two = grid('#######.', '#######.', '........', '........', '#######.', '........', '........', '........');
  const some = Core.play(state({ grid: two, hand: hand(shapeOf('#', '#')), clean: 2 }), 0, 4, 7);
  assert.equal(some.lines, 1);
  assert.notEqual(some.fit, 'loose');
  assert.equal(some.state.clean >= 2, true);
  assert.equal(Core.play(state({ grid: two, hand: hand(shapeOf('#', '#')), clean: 2 }), 0, 0, 7).fit, 'clean');
});
