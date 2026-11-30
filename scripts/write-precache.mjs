// Writes dist/precache.json: every code/style file of the web build. After the app starts, it quietly
// downloads these in the background (src/features/pwa/warmScreens.ts), so each screen opens instantly
// the first time instead of waiting for its code on a slow mobile connection.
import { readdirSync, writeFileSync } from 'node:fs';

const DIST = process.argv[2] ?? 'dist';
const files = [];
for (const dir of ['_expo/static/js/web', '_expo/static/css']) {
  try {
    for (const name of readdirSync(`${DIST}/${dir}`)) if (/\.(js|css)$/.test(name)) files.push(`/${dir}/${name}`);
  } catch {
    // folder not in this build
  }
}
writeFileSync(`${DIST}/precache.json`, JSON.stringify(files));
console.log(`precache: ${files.length} files listed`);
