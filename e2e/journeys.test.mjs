// Lift Me — end-to-end journeys on the built website + live Supabase, using the TEST accounts only.
// Run: npm run build:web && npm run test:e2e
// Each journey cleans up after itself (open rides cancelled, cash marked collected, test driver offline).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import {
  ACCOUNTS, book, chromium, cleanUp, DROPOFF, driverReady, login, phone, PICKUP, rpc, select, serveApp, text, wait,
} from './helpers.mjs';

let app, browser, passenger, driver;

before(async () => {
  app = await serveApp();
  browser = await chromium.launch();
  passenger = await login(ACCOUNTS.passenger);
  driver = await login(ACCOUNTS.driver);
  await cleanUp(passenger, driver);
});

after(async () => {
  await cleanUp(passenger, driver).catch(() => undefined);
  await browser?.close();
  app?.stop();
});

/** Books a ride and brings it to "driver arrived" through the real server functions. */
async function rideAtPickup(rideType, details) {
  await driverReady(driver);
  const ride = await book(passenger, rideType, details);
  await rpc(driver, 'accept_ride', { p_ride_id: ride.id });
  await rpc(driver, 'driver_arrived', { p_ride_id: ride.id });
  const [codes] = await select(passenger, `ride_secrets?select=start_pin,delivery_code&ride_id=eq.${ride.id}`);
  return { ride, codes };
}

/** The test courier's app, with the phone's GPS at this place. */
async function courierAt(place) {
  const d = await phone(browser, driver, { permissions: ['geolocation'], geolocation: { latitude: place.lat, longitude: place.lng } });
  d.on('dialog', (dlg) => dlg.accept());
  await d.goto(`${app.url}/driver`, { waitUntil: 'networkidle' });
  await wait(4000);
  return d;
}

/** Courier taps "Take photo" and picks a picture (on the website the camera opens as a file picker). */
async function takePhoto(page) {
  const jpeg = await page.screenshot({ type: 'jpeg', quality: 50 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByText(/^(Take|Retake) photo$/).click()]);
  await chooser.setFiles({ name: 'proof.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await wait(3000);
}

async function enterCode(page, label, code, button) {
  await page.getByLabel(`${label}, 4 digits`).fill(code);
  await page.getByText(button, { exact: true }).click();
}

describe('Lift Me journeys', { concurrency: false }, () => {
  test('signed out: login screen has every country, Kenya and the USA first', async () => {
    const p = await phone(browser, null);
    await p.goto(`${app.url}/phone`, { waitUntil: 'networkidle' });
    await p.getByLabel(/Country code/).click();
    const labels = await p.locator('[aria-label*=" +"]').evaluateAll((els) =>
      els.map((e) => e.getAttribute('aria-label')).filter((l) => !l.startsWith('Country code')).slice(0, 3));
    assert.deepEqual(labels.slice(0, 2), ['Kenya +254', 'United States +1']);
    await p.getByLabel('Search country or code').fill('ugan');
    await p.getByLabel(/^Uganda/).click();
    assert.ok((await text(p)).includes('+256'), 'picked Uganda');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  test('passenger home shows every service and the five tabs', async () => {
    const p = await phone(browser, passenger, { permissions: ['geolocation'], geolocation: { latitude: -1.2864, longitude: 36.8172 } });
    await p.goto(`${app.url}/passenger`, { waitUntil: 'networkidle' });
    await wait(3000);
    const t = (await text(p)).join(' ');
    for (const s of ['Where to?', 'Get around', 'Food delivery', 'Package delivery', 'Airport cab', 'Towing', 'Group hire', 'Activity', 'Wallet', 'Services', 'Profile']) {
      assert.ok(t.includes(s), `home shows "${s}"`);
    }
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  test('ride: passenger sees the PIN, driver needs it to start, finishing lands on the summary', async () => {
    const { ride, codes } = await rideAtPickup('boda_electric');
    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/trip/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(3000);
    assert.ok((await text(p)).includes('Your ride PIN'), 'rider sees the PIN card');

    const d = await phone(browser, driver);
    d.on('dialog', (dlg) => dlg.accept());
    await d.goto(`${app.url}/driver`, { waitUntil: 'networkidle' });
    await wait(4000);
    await enterCode(d, 'Ride PIN', codes.start_pin === '0000' ? '1111' : '0000', 'Start trip');
    await wait(2000);
    assert.ok((await text(d)).some((l) => l.includes('not right')), 'wrong PIN refused');
    await enterCode(d, 'Ride PIN', codes.start_pin, 'Start trip');
    await wait(3000);
    await d.getByText('Complete trip', { exact: true }).click();
    await wait(5000);
    assert.match(d.url(), /\/driver\/ride\//, 'driver is on the trip summary');
    assert.ok((await text(d)).includes('Trip summary'), 'summary shows (no crash)');
    assert.deepEqual(d.errors, []);
    await p.context().close();
    await d.context().close();
  });

  test('delivery: sender gets the code, courier needs photo + PIN at pickup and photo + code at drop-off', async () => {
    const details = { receiver_name: 'Test Receiver', receiver_phone: '0712345678', item: 'Envelope' };
    const { ride, codes } = await rideAtPickup('parcel_boda', details);
    assert.match(codes.delivery_code, /^\d{4}$/);
    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/trip/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(3000);
    const t = await text(p);
    assert.ok(t.includes('Delivery code') && t.includes('WhatsApp'), 'sender sees the code and the WhatsApp button');

    const d = await courierAt(PICKUP);
    await takePhoto(d);
    await d.getByLabel('Ride PIN, 4 digits').fill(codes.start_pin);
    await d.getByText('Confirm pickup', { exact: true }).click();
    await wait(4000);
    let [r] = await select(passenger, `rides?select=status&id=eq.${ride.id}`);
    assert.equal(r.status, 'in_progress', 'picked up with photo + PIN');

    await d.context().setGeolocation({ latitude: DROPOFF.lat, longitude: DROPOFF.lng });
    await takePhoto(d);
    await d.getByLabel('Delivery code, 4 digits').fill(codes.delivery_code);
    await d.getByText('Complete delivery', { exact: true }).click();
    await wait(5000);
    assert.ok((await text(d)).includes('Trip summary'), 'delivery finished');
    [r] = await select(passenger, `rides?select=status&id=eq.${ride.id}`);
    assert.equal(r.status, 'completed');
    const proofs = await select(passenger, `delivery_proofs?select=kind,distance_m&ride_id=eq.${ride.id}&order=kind`);
    assert.deepEqual(proofs.map((x) => x.kind), ['dropoff', 'pickup'], 'both proofs saved');
    assert.deepEqual(d.errors, []);
    await p.context().close();
    await d.context().close();
  });

  test('food: courier photographs the sealed order, customer sees the proof timeline', async () => {
    const details = { place_name: 'Test Restaurant', order_ref: 'E2E-1', items: 'Automatic test', prepaid: true };
    const { ride, codes } = await rideAtPickup('food_boda', details);
    const d = await courierAt(PICKUP);
    assert.ok((await text(d)).some((l) => l.includes('Collect order E2E-1 at Test Restaurant')), 'courier sees the order number');
    await takePhoto(d);
    assert.equal(await d.getByLabel('Ride PIN, 4 digits').count(), 0, 'no customer PIN at the restaurant');
    await d.getByLabel('The bag is sealed').click();
    await d.getByText('Confirm pickup', { exact: true }).click();
    await wait(4000);

    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/trip/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(4000);
    const t = (await text(p)).join(' ');
    assert.ok(t.includes('Your food is on the way') && t.includes('Order collected') && t.includes('Bag sealed'), 'customer sees pickup proof');

    await d.context().setGeolocation({ latitude: DROPOFF.lat, longitude: DROPOFF.lng });
    await takePhoto(d);
    await d.getByLabel('Delivery code, 4 digits').fill(codes.delivery_code);
    await d.getByText('Complete delivery', { exact: true }).click();
    await wait(5000);
    const [r] = await select(passenger, `rides?select=status&id=eq.${ride.id}`);
    assert.equal(r.status, 'completed', 'food delivered');
    assert.deepEqual(d.errors, []);
    assert.deepEqual(p.errors, []);
    await p.context().close();
    await d.context().close();
  });

  test('lost item: rider reports, driver finds it, chat reopens, rider closes it', async () => {
    const { ride, codes } = await rideAtPickup('boda_electric');
    await rpc(driver, 'start_trip_with_pin', { p_ride_id: ride.id, p_pin: codes.start_pin });
    await rpc(driver, 'complete_trip', { p_ride_id: ride.id });
    await rpc(driver, 'confirm_cash_payment', { p_ride_id: ride.id });

    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/trip/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(3000);
    await p.getByText('Left something behind?', { exact: true }).click();
    await p.getByLabel('Describe the item').fill('Blue water bottle (automatic test)');
    await p.getByText('Send to driver', { exact: true }).click();
    await wait(3000);
    assert.ok((await text(p)).includes('Lost item reported'), 'rider sees the report');

    const d = await phone(browser, driver);
    await d.goto(`${app.url}/driver/ride/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(4000);
    assert.ok((await text(d)).some((l) => l.includes('Blue water bottle')), 'driver sees what was left');
    await d.getByText('I found it', { exact: true }).click();
    await wait(4000);
    assert.ok((await text(p)).some((l) => l.includes('Your driver found it')), 'rider told live that it was found');

    await rpc(passenger, 'send_ride_message', { p_ride_id: ride.id, p_body: 'Thanks! Where can I collect it?' });
    await d.goto(`${app.url}/driver/chat/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(4000);
    assert.ok((await text(d)).includes('Thanks! Where can I collect it?'), 'chat reopened after the trip');

    await p.getByText('I got it back', { exact: true }).click();
    await wait(3000);
    assert.ok((await text(p)).some((l) => l.includes('You got your item back')), 'closed');
    assert.deepEqual([...p.errors, ...d.errors], []);
    await p.context().close();
    await d.context().close();
  });

  test('tip: M-Pesa prompt when Kenya takes M-Pesa in the app, otherwise no in-app tip (tip in cash)', async () => {
    const [market] = await select(passenger, 'markets?code=eq.nairobi&select=payment_methods');
    const mpesa = market.payment_methods.includes('mpesa');
    const { ride, codes } = await rideAtPickup('boda_electric');
    await rpc(driver, 'start_trip_with_pin', { p_ride_id: ride.id, p_pin: codes.start_pin });
    await rpc(driver, 'complete_trip', { p_ride_id: ride.id });
    await rpc(driver, 'confirm_cash_payment', { p_ride_id: ride.id });

    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/trip/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(3000);
    if (mpesa) {
      assert.ok((await text(p)).includes('Add a tip for your driver'), 'tip card shown');
      await p.getByText('KES 50', { exact: true }).click();
      await p.getByText('Tip KES 50', { exact: true }).click();
      await wait(6000);
      const after = await text(p);
      assert.ok(after.some((l) => l.includes('enter your M-Pesa PIN')), `rider told to check their phone: ${after.join(' | ')}`);
    } else {
      assert.ok(!(await text(p)).includes('Add a tip for your driver'), 'no in-app tip while Kenya is cash only');
    }
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  test('driver: Earnings opens the weekly statements', async () => {
    const d = await phone(browser, driver);
    await d.goto(`${app.url}/driver/earnings`, { waitUntil: 'networkidle' });
    await wait(3000);
    await d.getByText('Weekly statements', { exact: true }).click();
    await wait(3000);
    const lines = await text(d);
    assert.ok(lines.some((l) => l.includes('Every Monday morning')), 'statements page opens');
    assert.ok(lines.some((l) => l === 'You earned') || lines.includes('No statements yet'), `shows statements or the empty note: ${lines.join(' | ')}`);
    assert.deepEqual(d.errors, []);
    await d.context().close();
  });

  test('chat: a quick reply from the rider reaches the driver', async () => {
    await driverReady(driver);
    const ride = await book(passenger, 'boda_electric');
    await rpc(driver, 'accept_ride', { p_ride_id: ride.id });
    const p = await phone(browser, passenger);
    await p.goto(`${app.url}/passenger/chat/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(3000);
    await p.getByText('Coming out now', { exact: true }).click();
    const d = await phone(browser, driver);
    await d.goto(`${app.url}/driver/chat/${ride.id}`, { waitUntil: 'networkidle' });
    await wait(4000);
    assert.ok((await text(d)).includes('Coming out now'), 'driver sees the message');
    await rpc(passenger, 'cancel_ride', { p_ride_id: ride.id, p_reason: 'Automatic test' });
    await p.context().close();
    await d.context().close();
  });

  test('a new release shows the "Update available" pop-up', async () => {
    // No service worker here: it would fetch the page itself, past the test's fake "new version".
    const p = await phone(browser, null, { serviceWorkers: 'block' });
    await p.goto(`${app.url}/welcome`, { waitUntil: 'networkidle' });
    // Pretend the server now has a newer version (a different shared code file).
    await p.route(`${app.url}/`, async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/__common-[a-f0-9]+/, '__common-ffffffffffffffffffffffffffffffff');
      await route.fulfill({ response: res, body: html });
    });
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await wait(3000);
    assert.equal(await p.getByText('Update available').count(), 1);
    await p.context().close();
  });

  test('security: a driver cannot read ride codes', async () => {
    const { ride } = await rideAtPickup('boda_electric');
    const rows = await select(driver, `ride_secrets?select=start_pin&ride_id=eq.${ride.id}`);
    assert.deepEqual(rows, [], 'driver gets nothing');
    await assert.rejects(rpc(driver, 'start_trip', { p_ride_id: ride.id }), /ride_pin_needed/, 'cannot start without the PIN');
    await rpc(passenger, 'cancel_ride', { p_ride_id: ride.id, p_reason: 'Automatic test' });
  });
});
