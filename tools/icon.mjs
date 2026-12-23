// Draws the app icon: the score's lettering as a G, with a block slotting in as its crossbar.
// Run `node tools/icon.mjs` after a change; it rewrites the three icon_*.xml files in android/res/drawable.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const INK = '#06070b', LINE = '#f4f7fc', BLUE = '#1f6fe0', SKY = '#3d8bff', RED = '#e5484d', GOLD = '#ffc531';
const num = (v) => +v.toFixed(2);

// The canvas is 108 square; launchers crop it to a circle or rounded square about 72 across.
const turn = (cx, cy, degrees, scale = 1) => {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a) * scale, s = Math.sin(a) * scale;
  return ([x, y]) => [num(cx + x * c - y * s), num(cy + x * s + y * c)];
};
const polygon = (points, at) => `M${points.map((p) => at(p).join(',')).join('L')}z`;
function rounded(points, radius, at) {
  const toward = (p, q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(radius, d / 2) / d; return at([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]).join(','); };
  return points.map((p, i) => `${i ? 'L' : 'M'}${toward(p, points.at(i - 1))}Q${at(p).join(',')} ${toward(p, points[(i + 1) % points.length])}`).join('') + 'z';
}
// Rows of dots whose size depends on how far down they are
function halftone([x0, y0, x1, y1], step, strength, at) {
  let d = '';
  for (let row = 0, y = y0; y <= y1; row++, y += step * 0.6) for (let x = x0 + (row % 2) * step * 0.5; x <= x1; x += step) {
    const r = num(step * 0.62 * Math.min(1, strength(y)));
    if (r > 0.3) { const [cx, cy] = at([x, y]); d += `M${num(cx - r)},${cy}a${r},${r} 0 1,0 ${num(2 * r)},0a${r},${r} 0 1,0 ${num(-2 * r)},0`; }
  }
  return d;
}

const page = turn(0, 0, 0);
function back() {
  let rays = '';
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 2 * Math.PI + (i % 3) * 0.06, half = 0.045 + (i % 3) * 0.022, near = 16 * (1 + (i % 4) * 0.12), end = (angle, r) => [54 + Math.cos(angle) * r, 54 + Math.sin(angle) * r];
    rays += polygon([end(a, near), end(a - half, 80), end(a + half, 80)], page);
  }
  return [
    { d: 'M0,0h108v108h-108z', fill: BLUE },
    { d: rays, fill: SKY },
    { d: halftone([4, 50, 104, 106], 6.4, (y) => (y - 58) / 42, page), fill: '#06143c', alpha: 0.42 },
  ];
}

const LETTER = [[15, -12.5], [8, -21], [-8, -21], [-17.5, -12], [-19, 10.5], [-11, 21], [8, 21], [16, 14], [16, 6], [4, 6], [2, 10], [-4, 10], [-7, 6.5], [-5.5, -7.5], [-2.5, -10.5], [2, -10.5], [4, -8]];
const BLOCK = [[-1, -0.5], [1, -0.5], [1, 0.5], [-1, 0.5]];
const cells = (points, size) => points.map(([x, y]) => [x * size, y * size]);

function front() {
  const spikes = (at) => polygon(Array.from({ length: 26 }, (_, i) => { const a = (i / 13) * Math.PI - 0.3, k = i % 2 ? 0.74 : 0.95 + 0.09 * (i % 3); return [Math.cos(a) * 36 * k, Math.sin(a) * 34.5 * k]; }), at);
  const out = [{ d: spikes(turn(56.2, 56.8, 0)), fill: INK }, { d: spikes(turn(54, 54, 0)), fill: RED, stroke: LINE, width: 2.2 }];

  const at = turn(51.5, 53, -6, 1.04), sunk = (by, dx, dy) => (p) => { const [x, y] = by(p); return [num(x + dx), num(y + dy)]; };
  for (let i = 5; i >= 0; i--) out.push({ d: rounded(LETTER, 2.2, sunk(at, i * 0.8, i)), fill: INK, stroke: INK, width: 4.6 });
  const face = rounded(LETTER, 2.2, at);
  out.push({ d: face, fill: '#ffffff' }, { clip: face, d: halftone([-22, -7, 22, 24], 4.4, (y) => (y + 7) / 17, at), fill: GOLD });

  const s = 10.5, on = turn(62, 57.5, -6), shape = cells(BLOCK, s);
  for (const by of [sunk(on, 2, 2.6), on]) out.push({ d: rounded(shape, s * 0.17, by), fill: INK, stroke: INK, width: s * 0.2 + 1.6 });
  out.push(
    { d: rounded(shape, s * 0.15, on), fill: '#2a7bf0', stroke: LINE, width: s * 0.2 },
    { d: polygon(cells([[-0.9, 0.24], [0.9, 0.24], [0.9, 0.4], [-0.9, 0.4]], s), on), fill: '#1650a8' },
    { d: polygon(cells([[-0.03, -0.4], [0.03, -0.4], [0.03, 0.4], [-0.03, 0.4]], s), on), fill: '#1650a8' },
  );
  return out;
}
// One flat colour, for launchers that tint every icon to match the wallpaper
const mono = () => [
  { d: rounded(LETTER, 2.2, turn(52.5, 54, -6, 1.04)), fill: '#ffffff' },
  { d: rounded(cells(BLOCK, 9), 1.8, turn(64, 52.6, -6)), fill: '#ffffff' },
];

function vector(note, paths) {
  const one = ({ d, fill, stroke, width, alpha, clip }) => {
    const path = `<path${fill ? ` android:fillColor="${fill}"` : ''}${alpha ? ` android:fillAlpha="${alpha}"` : ''}${stroke ? ` android:strokeColor="${stroke}" android:strokeWidth="${num(width)}" android:strokeLineJoin="round"` : ''} android:pathData="${d}" />`;
    return clip ? `    <group>\n        <clip-path android:pathData="${clip}" />\n        ${path}\n    </group>` : `    ${path}`;
  };
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} Made by tools/icon.mjs. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n${paths.map(one).join('\n')}\n</vector>\n`;
}
const folder = fileURLToPath(new URL('../android/res/drawable/', import.meta.url));
writeFileSync(`${folder}icon_back.xml`, vector('Rays and halftone behind the icon.', back()));
writeFileSync(`${folder}icon_front.xml`, vector('A G with a block for its crossbar, on a comic burst.', front()));
writeFileSync(`${folder}icon_mono.xml`, vector('Single-colour version for tinted icons.', mono()));
