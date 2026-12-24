// Writes the list of app files and a fingerprint of their contents into app/sw.js.
// Any change to the app gives a new fingerprint, which is how phones notice an update.
//   node tools/stamp-sw.mjs           write it
//   node tools/stamp-sw.mjs --check   fail if it is out of date
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const files = fs.readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && !e.name.startsWith('.'))
  .map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
  .filter((f) => f !== 'sw.js').sort();
const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f + '\0').update(fs.readFileSync(path.join(root, f)));
const version = hash.digest('hex').slice(0, 12);

const sw = path.join(root, 'sw.js');
const now = fs.readFileSync(sw, 'utf8');
const next = now
  .replace(/^const VERSION = .*$/m, `const VERSION = '${version}';`)
  .replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(['./', ...files.map((f) => './' + f)])};`);
if (process.argv.includes('--check')) {
  if (now !== next) { console.error('app/sw.js is out of date. Run: npm run stamp'); process.exit(1); }
  console.log('app/sw.js is up to date.');
} else { fs.writeFileSync(sw, next); console.log(`Stamped ${version} (${files.length} files).`); }
