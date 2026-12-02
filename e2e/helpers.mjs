// Helpers for the end-to-end tests: the live Supabase project + the built web app, with the TEST accounts only
// (phone numbers with the fixed code 123456 in Supabase Auth). Never point these at real people.
import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { chromium, devices } = require('playwright');

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
export const SUPABASE_URL = env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const ACCOUNTS = {
  passenger: '254700000001', // Test Passenger (Kenya)
  driver: '254700000011', // Test Driver One (Kenya, Boda Electric)
};
// Central Nairobi: the test pickup and a nearby drop-off.
export const PICKUP = { lat: -1.2864, lng: 36.8172, address: 'Kenyatta Avenue, CBD' };
export const DROPOFF = { lat: -1.2615, lng: 36.8029, address: 'Sarit Centre' };

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Logs a test phone number in (code 123456) and returns its session. */
export async function login(phone) {
  await fetch(`${SUPABASE_URL}/auth/v1/otp`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: `+${phone}` }) });
  const res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'sms', phone: `+${phone}`, token: '123456' }),
  });
  const s = await res.json();
  if (!s.access_token) throw new Error(`login failed for ${phone}: ${JSON.stringify(s).slice(0, 200)}`);
  s.expires_at ??= Math.floor(Date.now() / 1000) + s.expires_in;
  return s;
}

async function call(path, session, body) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 300)}`);
  return data;
}
export const rpc = (session, fn, args = {}) => call(`/rest/v1/rpc/${fn}`, session, args);
export const fn = (session, name, body) => call(`/functions/v1/${name}`, session, body);
export const select = (session, query) => call(`/rest/v1/${query}`, session);

/** Puts the test driver online at the pickup. */
export async function driverReady(driver) {
  await rpc(driver, 'set_driver_online', { p_online: true });
  await rpc(driver, 'update_driver_location', { p_lat: PICKUP.lat - 0.0002, p_lng: PICKUP.lng + 0.0002, p_heading: 0 });
}

/** Books a ride as the passenger (through the real quote + booking functions). */
export async function book(passenger, rideType, details) {
  const q = await fn(passenger, 'get-quote', { pickup: PICKUP, dropoff: DROPOFF });
  return rpc(passenger, 'request_ride', { p_quote_id: q.quote.id, p_ride_type: rideType, p_payment_method: 'cash', ...(details ? { p_details: details } : {}) });
}

/** Ends anything the test accounts left open, and takes the driver offline. */
export async function cleanUp(passenger, driver) {
  const open = await select(passenger, `rides?select=id,status&passenger_id=eq.${passenger.user.id}&status=in.(scheduled,searching,accepted,arrived)`);
  for (const r of open) await rpc(passenger, 'cancel_ride', { p_ride_id: r.id, p_reason: 'Automatic test' }).catch(() => undefined);
  const done = await select(driver, `rides?select=id,payments(status,method)&driver_id=eq.${driver.user.id}&status=eq.completed&order=completed_at.desc&limit=5`);
  for (const r of done) {
    if (r.payments?.status === 'pending' && r.payments?.method === 'cash') await rpc(driver, 'confirm_cash_payment', { p_ride_id: r.id }).catch(() => undefined);
  }
  await rpc(driver, 'set_driver_online', { p_online: false }).catch(() => undefined);
}

/** Serves the built website (dist/) on a local port. */
export async function serveApp(port = 8095) {
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) throw new Error('No build found: run `npm run build:web` first.');
  const proc = spawn('npx', ['serve', '-s', 'dist', '-l', String(port)], { cwd: new URL('..', import.meta.url).pathname, stdio: 'ignore', detached: true });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/`)).ok) break;
    } catch {
      // not up yet
    }
    await wait(250);
  }
  return { url: `http://localhost:${port}`, stop: () => process.kill(-proc.pid) };
}

/** A phone-sized browser tab, already logged in with this session (or logged out with none). */
export async function phone(browser, session, extra = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 14'], ...extra });
  if (session) {
    await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } }, [STORAGE_KEY, JSON.stringify(session)]);
  }
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return page;
}

export const text = async (page) => (await page.locator('body').innerText()).split('\n').filter(Boolean);
