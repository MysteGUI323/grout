// Builds Grout.apk with the installed Android SDK and JDK. Run: node build.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url)), out = join(root, 'build'), app = join(root, 'android');
const sdk = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const newest = (dir, ok) => join(sdk, dir, readdirSync(join(sdk, dir)).filter((n) => ok.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop());
const tools = newest('build-tools', /^[\d.]+$/), jar = join(newest('platforms', /^android-[\d.]+$/), 'android.jar');
const jdk = process.env.JAVA_HOME || spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8' }).stderr.match(/java\.home = (.+)/)[1].trim();
const java = (name) => join(jdk, 'bin', name);
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' });
const files = (dir, ext) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => join(dir, f));

rmSync(out, { recursive: true, force: true });
for (const d of ['gen', 'classes', 'dex']) mkdirSync(join(out, d), { recursive: true });

run(join(tools, 'aapt2'), 'compile', '--dir', join(app, 'res'), '-o', join(out, 'res.zip'));
run(join(tools, 'aapt2'), 'link', '-I', jar, '--manifest', join(app, 'AndroidManifest.xml'), '-A', join(root, 'www'), '--java', join(out, 'gen'),
  '--min-sdk-version', '26', '--target-sdk-version', '35', '-o', join(out, 'raw.apk'), join(out, 'res.zip'));
run(java('javac'), '--release', '11', '-Xlint:-options,-deprecation', '-cp', jar, '-d', join(out, 'classes'), ...files(join(app, 'src'), '.java'), ...files(join(out, 'gen'), '.java'));
run(java('java'), '-cp', join(tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '26', '--lib', jar, '--output', join(out, 'dex'), ...files(join(out, 'classes'), '.class'));
run(java('jar'), 'ufM', join(out, 'raw.apk'), '-C', join(out, 'dex'), 'classes.dex');
run(join(tools, 'zipalign'), '-f', '4', join(out, 'raw.apk'), join(out, 'aligned.apk'));

// Android only accepts an update signed with the same key, so keep this file.
const key = join(app, 'grout.keystore');
if (!existsSync(key)) run(java('keytool'), '-genkeypair', '-keystore', key, '-alias', 'grout', '-storepass', 'grout-personal', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '20000', '-dname', 'CN=Grout');
const apk = join(root, 'Grout.apk');
run(java('java'), '-jar', join(tools, 'lib', 'apksigner.jar'), 'sign', '--ks', key, '--ks-pass', 'pass:grout-personal', '--v4-signing-enabled', 'false', '--out', apk, join(out, 'aligned.apk'));
run(java('java'), '-jar', join(tools, 'lib', 'apksigner.jar'), 'verify', apk);
console.log(`Built ${apk}`);
