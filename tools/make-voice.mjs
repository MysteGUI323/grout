// Packs the announcer recordings in tools/voice-src into www/voice.js: mono, trimmed, evenly loud.
// Run: node tools/make-voice.mjs   (see CREDITS.md for who made them)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LINES = { awesome: '13.', sick: '05.', whoa: '08.', nice: '11.', gnarly: '17.', epic: '19.', crushin: '01.', radical: '20.', unstoppable: '16.', righteous: '12.', gamer: '15.', bummer: '14.' };
const RATE = 24000, here = dirname(fileURLToPath(import.meta.url)), src = join(here, 'voice-src'), files = readdirSync(src);

function readWav(path) {
  const b = readFileSync(path);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`${path} is not a WAV file`);
  let fmt, data;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4), body = b.subarray(at + 8, Math.min(b.length, at + 8 + size));
    if (id === 'fmt ') fmt = { kind: body.readUInt16LE(0), channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    if (id === 'data') data = body;
    at += 8 + size + (size % 2);
  }
  const bytes = fmt.bits / 8, float = fmt.kind === 3;
  if (!float && ![16, 24, 32].includes(fmt.bits)) throw new Error(`${path}: unsupported ${fmt.bits}-bit audio`);
  const frames = Math.floor(data.length / (bytes * fmt.channels)), mono = new Float64Array(frames);
  for (let i = 0; i < frames; i++) for (let c = 0; c < fmt.channels; c++) {
    const o = (i * fmt.channels + c) * bytes;
    mono[i] += (float ? data.readFloatLE(o) : data.readIntLE(o, bytes) / 2 ** (fmt.bits - 1)) / fmt.channels;
  }
  return { mono, rate: fmt.rate };
}

// Windowed-sinc resampling, which filters out what the lower rate cannot carry
function resample({ mono, rate }) {
  const step = rate / RATE, cut = Math.min(1, 1 / step) * 0.94, reach = Math.ceil(16 * Math.max(1, step)), out = new Float64Array(Math.floor(mono.length / step));
  for (let i = 0; i < out.length; i++) {
    const mid = i * step, first = Math.ceil(mid - reach);
    for (let j = Math.max(0, first); j <= mid + reach && j < mono.length; j++) {
      const x = j - mid, a = Math.PI * x * cut;
      out[i] += mono[j] * cut * (x === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos((Math.PI * x) / reach));
    }
  }
  return out;
}

const lines = {};
for (const [name, prefix] of Object.entries(LINES)) {
  const pcm = resample(readWav(join(src, files.find((f) => f.startsWith(prefix))))), top = pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const heard = (v) => Math.abs(v) > top * 0.025;
  const cut = pcm.slice(Math.max(0, pcm.findIndex(heard) - 240), Math.min(pcm.length, pcm.findLastIndex(heard) + 1400));
  // Match loudness, not just peaks, so no line jumps out
  const voiced = cut.filter((v) => Math.abs(v) > top * 0.05), rms = Math.sqrt(voiced.reduce((s, v) => s + v * v, 0) / voiced.length), gain = Math.min(0.2 / rms, 0.95 / top);
  const fade = 700, packed = Int16Array.from(cut, (v, i) => Math.round(v * gain * Math.min(1, (cut.length - i) / fade, (i + 1) / 60) * 32767));
  lines[name] = Buffer.from(packed.buffer).toString('base64');
  console.log(name.padEnd(12), `${Math.round((packed.length / RATE) * 1000)} ms`, `gain ${gain.toFixed(2)}`);
}
writeFileSync(join(here, '..', 'www', 'voice.js'), `/* Announcer: "EL DUDE - Video Game Announcer" by VoiceBosch, https://opengameart.org/content/el-dude-video-game-announcer
   Licensed CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/ - trimmed, levelled and converted; shared under the same licence. */
const VOICE = ${JSON.stringify({ rate: RATE, lines })};\n`);
