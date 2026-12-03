// Accessibility check: runs axe-core (WCAG 2.2 AA rules) over the main screens of the built site with the TEST accounts,
// and checks nothing is wider than the screen at 200% zoom. Run: npm run build:web && npm run test:a11y
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { phone, serveApp, login, ACCOUNTS, wait, select } from './helpers.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const AXE = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const app = await serveApp(8094);
const browser = await chromium.launch();
const passenger = await login(ACCOUNTS.passenger);
const driver = await login(ACCOUNTS.driver);
const [ride] = await select(passenger, `rides?select=id&passenger_id=eq.${passenger.user.id}&driver_id=eq.${driver.user.id}&status=eq.completed&order=completed_at.desc&limit=1`);
const pages = [
  [passenger, `/passenger/trip/${ride.id}`], [passenger, `/passenger/chat/${ride.id}`], [driver, `/driver/ride/${ride.id}`],
  [null, '/welcome'], [null, '/phone'],
  [passenger, '/passenger'], [passenger, '/passenger/rides'], [passenger, '/passenger/wallet'], [passenger, '/passenger/services'],
  [passenger, '/passenger/account'], [passenger, '/passenger/help'], [passenger, '/passenger/where-to'],
  [driver, '/driver'], [driver, '/driver/earnings'], [driver, '/driver/account'], [driver, '/driver/statements'],
];
const summary = {};
for (const [who, path] of pages) {
  const p = await phone(browser, who);
  await p.goto(app.url + path, { waitUntil: 'networkidle' });
  await wait(3500);
  await p.addScriptTag({ content: AXE });
  const res = await p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length,
      ex: v.nodes.slice(0, 3).map((x) => (x.target.join(' ') + ' :: ' + (x.failureSummary || '').split('\n').slice(1, 2).join('')).slice(0, 220)) }));
  });
  // Page wider than the screen at 200% zoom (= 196 px wide)?
  await p.setViewportSize({ width: 196, height: 400 });
  await wait(800);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) summary.overflow = (summary.overflow ?? 0) + 1;
  console.log(`\n== ${path} (${who ? 'signed in' : 'signed out'}) overflow@200%: ${overflow}px`);
  for (const v of res) {
    console.log(` [${v.impact}] ${v.id} ×${v.n}: ${v.help}`);
    for (const e of v.ex) console.log('     ' + e);
    summary[v.id] = (summary[v.id] ?? 0) + v.n;
  }
  await p.context().close();
}
console.log('\nSUMMARY', JSON.stringify(summary));
await browser.close(); app.stop();
if (Object.keys(summary).length) process.exit(1);
