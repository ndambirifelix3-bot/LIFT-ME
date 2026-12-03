// Lets the browser fetch everything the first screen needs at the same time as the main code.
// (runs after `expo export -p web`, after subset-fonts.mjs, which renames font files.)
//
// Without this, a phone on slow data downloads the main code, runs it, and only then learns it needs the
// layout and the welcome screen, which it then fetches one after another, each costing a full round trip.
// Adding <link rel="preload"> tags for them to index.html removes that wait. (They are small. Fonts are left
// out on purpose: on the web the app does not wait for them, and preloading them would slow the main code.)
//
// The screen files have content-hashed names, so they are looked up in the build: the main bundle holds
// a map from route file ("./(auth)/welcome.tsx") to module number, and from module number to file name.
// If Expo changes that format, the script just adds fewer tags and prints a warning; the app still works.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
const ROUTES = ['./_layout.tsx', './index.tsx', './(auth)/_layout.tsx', './(auth)/welcome.tsx'];

const jsDir = join(DIST, '_expo/static/js/web');
const entryName = readdirSync(jsDir).find((f) => /^entry-.*\.js$/.test(f));
const entry = readFileSync(join(jsDir, entryName), 'utf8');

// module number -> "/_expo/static/js/web/<file>.js"
const urls = {};
for (const m of entry.matchAll(/"(\d+)":"(\/_expo\/static\/js\/web\/[^"]+\.js)"/g)) urls[m[1]] = m[2];

const links = [];
for (const route of ROUTES) {
  const at = entry.indexOf(`"${route}":{enumerable:!0,get:()=>`);
  if (at < 0) continue;
  const slot = /\(d\[(\d+)\],d\.paths\)/.exec(entry.slice(at, at + 200));
  // The routes module's dependency list follows its code: {"0":760,"1":12,...,"paths":{...}}.
  const end = entry.indexOf('"paths":{', at);
  if (!slot || end < 0) continue;
  const deps = Object.fromEntries([...entry.slice(at, end).matchAll(/"(\d+)":(\d+)/g)].map((m) => [m[1], m[2]]));
  const url = urls[deps[slot[1]]];
  if (url) links.push(`<link rel="preload" href="${url}" as="script">`);
}
const htmlPath = join(DIST, 'index.html');
const html = readFileSync(htmlPath, 'utf8');
const scripts = ROUTES.length;
const found = links.length;
if (found < scripts) console.warn(`preload: only found ${found} of ${scripts} first-screen code files (Expo's bundle format may have changed)`);
writeFileSync(htmlPath, html.replace('</head>', `${links.join('')}</head>`));
console.log(`preload: ${links.length} files added to index.html`);
