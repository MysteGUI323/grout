// Packs the background track into www/music.js. Run: node tools/make-music.mjs   (see CREDITS.md)
// It has to live inside a script because Android's WebView will not let a page read audio files directly.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mp3 = readFileSync(join(here, 'music-src', 'emmraan-background-funk-bass-guitar-drums-loop-234433.mp3'));
writeFileSync(join(here, '..', 'www', 'music.js'), `/* "Background Funk ( Bass, Guitar, Drums, Loop )" by Emmraan, from Pixabay: https://pixabay.com/music/funk-background-funk-bass-guitar-drums-loop-234433/
   Used under the Pixabay Content License, https://pixabay.com/service/license-summary/ */
window.MUSIC = '${mp3.toString('base64')}';\n`);
console.log(`packed ${(mp3.length / 1e6).toFixed(2)} MB`);
