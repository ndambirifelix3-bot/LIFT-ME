// Speed check: how fast the built web app opens on a budget Android phone on slow 4G
// (1.6 Mbps down, 150 ms latency, CPU 4x slower). Run: npm run build:web && npm run test:speed
// Results on 3 Dec 2026: login 4.6 s, passenger home 6.6 s, return visit 2.3 s to usable.
import { createRequire } from 'node:module';
import { login, serveApp, wait, ACCOUNTS } from './helpers.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const STORAGE_KEY = 'sb-sfvnchzihitdpblnjfvv-auth-token';
const app = await serveApp(8097);
const browser = await chromium.launch();
const session = await login(ACCOUNTS.passenger);
async function run(label, path, signedIn, ctxReuse) {
  const ctx = ctxReuse ?? await browser.newContext({ ...devices['Pixel 5'] });
  if (signedIn && !ctxReuse) await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [STORAGE_KEY, JSON.stringify(session)]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0; const big = [];
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  cdp.on('Network.responseReceived', (e) => { const u = e.response.url; if (/\.(js|css|ttf|woff2?|png|jpg|webp)/.test(u)) big.push(u); });
  const t0 = Date.now();
  await page.goto(app.url + path);
  const marker = signedIn ? 'Where to?' : 'Sign up';
  await page.getByText(marker, { exact: false }).first().waitFor({ timeout: 90000 });
  const ready = Date.now() - t0;
  const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
  await wait(1500);
  console.log(`${label}: content ${fcp ? Math.round(fcp) + ' ms' : '?'} · usable ${ready} ms · downloaded ${(bytes / 1024).toFixed(0)} KB`);
  return { ctx, page, big };
}
const a = await run('Login page, first visit', '/', false);
await a.ctx.close();
const b = await run('Passenger home, first visit', '/passenger', true);
await b.page.close();
const c = await run('Passenger home, return visit', '/passenger', true, b.ctx);
await c.ctx.close();
await browser.close(); app.stop();
