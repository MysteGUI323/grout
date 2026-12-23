const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../www/core.js');
const { N, SHAPES, POWER, tile } = Core;

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const blank = (grid) => grid.every((v) => !v);
// A random board with no finished lines on it
function board(rng, fill, powered) {
  const grid = Core.emptyGrid().map(() => (rng() < fill ? tile(1 + Math.floor(rng() * 6), powered && rng() < 0.06 ? 1 + Math.floor(rng() * 4) : 0) : 0));
  for (let i = 0; i < N; i++) { grid[i * N + ((i * 3) % N)] = 0; }
  return grid;
}
function follow(grid, steps) {
  for (const { shape, r, c } of steps) {
    assert.ok(Core.canPlace(grid, SHAPES[shape], r, c));
    grid = Core.drop(grid, SHAPES[shape], r, c, 1).grid;
  }
  return grid;
}
// Can this hand empty the board, played in some order?
function empties(grid, hand) {
  if (blank(grid)) return true;
  return hand.some((p, i) => {
    const s = SHAPES[p.shape], rest = hand.filter((_, j) => j !== i);
    for (let r = 0; r + s.h <= N; r++) for (let c = 0; c + s.w <= N; c++)
      if (Core.canPlace(grid, s, r, c) && empties(Core.preview(grid, Core.pieceTiles(p, r, c)).grid, rest)) return true;
    return false;
  });
}

test('planned routes really do empty the board, without too many tiny pieces', () => {
  const rng = seeded(1);
  let routes = 0;
  for (let i = 0; i < 1500; i++) {
    const grid = board(rng, 0.03 + 0.6 * rng(), i % 2), route = blank(grid) ? null : Core.planClear(grid, rng);
    if (!route) continue;
    routes++;
    assert.ok(route.length <= 9);
    assert.ok(route.filter((p) => SHAPES[p.shape].cells.length === 1).length <= 4);
    assert.ok(blank(follow(grid, route)), `board ${i}`);
  }
  assert.ok(routes > 100, `${routes}`);
});

test('a tidy board nearly always has a route', () => {
  const rng = seeded(2);
  let routes = 0;
  for (let i = 0; i < 200; i++) {
    const grid = Core.emptyGrid(), top = Math.floor(rng() * 6), wide = 3 + Math.floor(rng() * 4);
    for (let r = top; r < top + 3; r++) for (let c = 0; c < wide - (r - top) % 2; c++) grid[r * N + c] = 1;
    if (Core.planClear(grid, rng)) routes++;
  }
  assert.ok(routes >= 190, `${routes}`);
});

test('a dealt hand is the start of such a route', () => {
  let checked = 0;
  for (let i = 0; i < 300; i++) {
    const grid = board(seeded(i), 0.05 + 0.001 * i);
    const route = !blank(grid) && Core.planClear(grid, seeded(i + 1000));
    if (!route || route.length <= 3) continue; // hands that could finish the job are sometimes held back
    checked++;
    const want = route.slice(0, 3).map((p) => p.shape), got = Core.deal(grid, seeded(i + 1000)).map((p) => p.shape);
    for (const s of want) { assert.ok(got.includes(s)); got.splice(got.indexOf(s), 1); }
  }
  assert.ok(checked > 30, `${checked}`);
});

// Did this hand come from this route?
function follows(hand, route) {
  const got = hand.map((p) => p.shape);
  return route.every(({ shape }) => got.includes(shape) && got.splice(got.indexOf(shape), 1));
}
// Boards that three pieces or fewer can empty, with the route that deal() will find for them
function* nearlyDone(powered) {
  for (let i = 0; ; i++) {
    const grid = Core.emptyGrid(), rng = seeded(i);
    for (let r = 0; r < 2; r++) for (let c = 0; c < N; c++) if (rng() < 0.6) grid[(r + 3) * N + c] = tile(1 + Math.floor(rng() * 6), powered && rng() < 0.1 ? POWER.BOMB : 0);
    const lines = Core.fullLines(grid), route = !blank(grid) && !lines.rows.length && !lines.cols.length && Core.planClear(grid, seeded(i));
    if (route && route.length <= 3) yield { grid, route, i };
  }
}

test('a hand that finishes a full clear really can, powers included, but is not always dealt', () => {
  for (const mode of ['classic', 'powered']) {
    let seen = 0, finishing = 0, powers = 0;
    for (const { grid, route, i } of nearlyDone(mode === 'powered')) {
      const hand = Core.deal(grid, seeded(i), mode);
      if (follows(hand, route)) {
        finishing++;
        if (hand.some((p) => p.power)) powers++;
        assert.ok(empties(grid, hand), `${mode} ${i}`);
      }
      if (++seen === 60) break;
    }
    assert.ok(finishing > 25 && finishing < 54, `${mode} ${finishing}`);
    if (mode === 'powered') assert.ok(powers > 5);
  }
});

test('after a full clear, finishing hands are held back for a while', () => {
  let seen = 0, finishing = 0;
  for (const { grid, route, i } of nearlyDone(false)) {
    if (follows(Core.deal(grid, seeded(i), 'classic', 0, { rest: 1 }), route)) finishing++;
    if (++seen === 60) break;
  }
  assert.ok(finishing <= 6, `${finishing}`); // only by luck
});

test('the wait after a full clear counts down in lines, and is saved', () => {
  const grid = Core.emptyGrid(); for (let c = 0; c < N - 1; c++) grid[c] = 1;
  const hand = [{ shape: 0, color: 1 }, { shape: 0, color: 2 }, { shape: 0, color: 3 }];
  const start = { ...Core.newGame(0, seeded(3)), grid, hand };
  assert.equal(start.rest, 0);
  const { state, swept } = Core.play(start, 0, 0, N - 1, seeded(4));
  assert.ok(swept); assert.equal(state.rest, Core.CLEAR_REST); assert.ok(Core.CLEAR_REST > 0);
  const busy = grid.slice(); busy[63] = 1;
  const next = Core.play({ ...state, grid: busy }, 1, 0, N - 1, seeded(5)).state;
  assert.equal(next.rest, Core.CLEAR_REST - 1);
  assert.equal(Core.play({ ...next, rest: 0, grid: busy }, 2, 0, N - 1, seeded(5)).state.rest, 0);
  assert.equal(Core.restore(JSON.parse(JSON.stringify(next))).rest, next.rest);
  for (const rest of [undefined, -1, 'x', 1e9]) assert.ok([0, Core.CLEAR_REST].includes(Core.restore({ ...next, rest }).rest));
});

test('powered never deals an impossible hand to a player with no grout', () => {
  let relied = 0;
  for (let i = 0; i < 250; i++) {
    const grid = board(seeded(i), 0.3 + 0.0016 * i), can = (hand) => Core.solvable(grid, hand.map((p) => SHAPES[p.shape]), { left: 1e6 });
    for (const lines of [0, 1000]) assert.ok(can(Core.deal(grid, seeded(i + 1), 'powered', lines, { charges: 0 })), `board ${i}`);
    if (!can(Core.deal(grid, seeded(i + 1), 'powered', 1000, { charges: 1 }))) relied++;
  }
  assert.ok(relied > 5, `${relied}`); // with a charge in hand, tight corners are fair game
});

test('emptying the board always counts as a clean fit', () => {
  const grid = Core.emptyGrid(); for (let c = 0; c < N - 1; c++) grid[c] = 1;
  const state = { ...Core.newGame(0, seeded(3)), grid, hand: [{ shape: 0, color: 1 }, null, null] };
  const turn = Core.play(state, 0, 0, N - 1, seeded(4));
  assert.equal(turn.swept, true); assert.equal(turn.fit, 'clean');
});

test('games heat up: bigger pieces, and fewer crumbs, as lines are cleared', () => {
  const size = (p) => SHAPES[p.shape].cells.length;
  for (const mode of ['classic', 'powered']) {
    const seen = [0, 1000].map((lines) => {
      let squares = 0, crumbs = 0, boards = 0;
      for (let i = 0; i < 600; i++) {
        const grid = board(seeded(i), 0.12);
        if (blank(grid) || !Core.planClear(grid, seeded(i + 1))) continue;
        const hand = Core.deal(grid, seeded(i + 1), mode, lines);
        boards++; squares += hand.reduce((sum, p) => sum + size(p), 0) / 3; crumbs += hand.filter((p) => size(p) <= 2).length;
      }
      return { squares: squares / boards, crumbs: crumbs / boards };
    });
    assert.ok(seen[1].squares > seen[0].squares + 0.4, `${mode} ${JSON.stringify(seen)}`);
    assert.ok(seen[1].crumbs < seen[0].crumbs * 0.75, `${mode} ${JSON.stringify(seen)}`);
  }
});

test('a hot classic hand can still always be placed', () => {
  for (let i = 0; i < 200; i++) {
    const grid = board(seeded(i), 0.1 + 0.002 * i), hand = Core.deal(grid, seeded(i + 1), 'classic', 1000);
    assert.ok(Core.solvable(grid, hand.map((p) => SHAPES[p.shape]), { left: 1e6 }), `board ${i}`);
  }
});
