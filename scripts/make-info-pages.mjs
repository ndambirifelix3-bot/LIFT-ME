// Writes the public information pages (public/kenya.html, public/usa.html, public/drive.html).
// They are plain HTML, readable at once by people, search engines and AI assistants (the app itself
// needs JavaScript). Served at rideliftme.com/kenya, /usa and /drive. Run: node scripts/make-info-pages.mjs
// Keep the facts in step with the app (ride types, payment methods, documents). No prices: they are set per market.
// Commission rates ARE published on /drive: if they change in Admin -> Pricing, update COMMISSION here and re-run.
import { writeFileSync } from 'node:fs';

const SITE = 'https://rideliftme.com';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const COMMISSION = {
  kenya: 12,
  kenyaOffer: { days: 60, trips: 100 },
  usa: { rides: 15, airportAndParcels: 20, shuttles: 12, towing: 15 },
};

const NAV = [
  ['/kenya', 'Kenya'],
  ['/usa', 'United States'],
  ['/drive', 'Drive with Lift Me'],
];

function page({ path, title, description, h1, intro, sections, cta, schema }) {
  const url = `${SITE}${path}`;
  const body = sections
    .map((s) => `<section><h2>${esc(s.h2)}</h2>${s.html}</section>`)
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${url}" />
<meta name="theme-color" content="#101010" />
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png?v=2" />
<link rel="icon" href="/favicon.ico" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png?v=2" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Lift Me" />
<meta property="og:url" content="${url}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:image" content="${SITE}/brand/og-image.png?v=2" />
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">${JSON.stringify(schema)}</script>
<style>
:root{--pink:#DB006E;--pink-dark:#FF4FA3;--black:#101010;--text:#171717;--muted:#555;--line:#e5e5e5;--bg:#f5f5f5}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text);background:var(--bg);line-height:1.6;font-size:17px}
a{color:var(--pink)}
header{background:var(--black);padding:16px}
.bar{max-width:880px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.bar img{display:block;height:44px;width:auto}
.bar nav{display:flex;gap:16px;flex-wrap:wrap}
.bar nav a{color:#fff;text-decoration:none;font-size:15px}
.bar nav a[aria-current]{color:var(--pink-dark);font-weight:600}
.hero{background:var(--black);color:#fff;padding:24px 16px 40px}
.hero div{max-width:880px;margin:0 auto}
.hero h1{font-size:clamp(28px,6vw,42px);line-height:1.15;margin:8px 0 12px}
.hero p{color:#d9d9d9;margin:0 0 24px;max-width:640px}
.btn{display:inline-block;background:var(--pink);color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:12px}
.btn:hover{background:#B8005C}
main{max-width:880px;margin:0 auto;padding:8px 16px 32px}
section{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px;margin-top:16px}
h2{font-size:22px;margin:0 0 8px}
ul{padding-left:20px;margin:8px 0}
li{margin:4px 0}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:12px}
.cols div{background:var(--bg);border-radius:12px;padding:14px}
.cols h3{margin:0 0 4px;font-size:17px}
.cols p{margin:0;color:var(--muted);font-size:15px}
ol{padding-left:22px}
.cta{text-align:center;padding:32px 16px}
footer{border-top:1px solid var(--line);padding:24px 16px;color:var(--muted);font-size:14px;text-align:center}
footer a{color:var(--text)}
</style>
</head>
<body>
<header><div class="bar">
<a href="/" aria-label="Lift Me home"><img src="/brand/splash-logo.png" alt="Lift Me" width="119" height="44" /></a>
<nav aria-label="Lift Me pages">${NAV.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
</div></header>
<div class="hero"><div>
<h1>${esc(h1)}</h1>
<p>${intro}</p>
<a class="btn" href="/">${esc(cta)}</a>
</div></div>
<main>
${body}
<div class="cta"><a class="btn" href="/">${esc(cta)}</a></div>
</main>
<footer>
<p>Lift Me — Move smarter. Rides, bodas, deliveries, airport cabs, towing and group hire in Kenya and the United States.</p>
<p>${NAV.map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ')} · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Use</a></p>
<p>Help with a trip or your account: <a href="mailto:support@rideliftme.com">support@rideliftme.com</a> · Business enquiries (partners, press, companies): <a href="mailto:info@rideliftme.com">info@rideliftme.com</a></p>
<p>Built by <a href="https://www.linkedin.com/in/felix-ndambiri" rel="author">Felix Ndambiri</a></p>
</footer>
</body>
</html>
`;
}

const developer = { '@type': 'Person', name: 'Felix Ndambiri', jobTitle: 'Full-Stack Developer', url: 'https://www.linkedin.com/in/felix-ndambiri' };
const org = { '@type': 'Organization', name: 'Lift Me', url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png`, email: 'support@rideliftme.com',
  contactPoint: [
    { '@type': 'ContactPoint', contactType: 'customer support', email: 'support@rideliftme.com' },
    { '@type': 'ContactPoint', contactType: 'sales', email: 'info@rideliftme.com' },
  ] };
const tile = (h, p) => `<div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`;

const pages = {
  'kenya.html': page({
    path: '/kenya',
    title: 'Lift Me Kenya — rides, bodas, food and parcel delivery, airport cabs · Pay with M-Pesa',
    description: 'Book a car, a boda (electric or petrol), food delivery from any restaurant or hotel, parcel delivery, an airport cab to JKIA, a tow truck or a shuttle anywhere in Kenya with Lift Me. See the price first, pay with M-Pesa or cash, and track your driver live.',
    h1: 'Rides, bodas and deliveries across Kenya',
    intro: 'Lift Me is a Kenyan ride-hailing and delivery app. Book a car or a boda in seconds, see the price before you go, pay with M-Pesa or cash, and watch your driver arrive on the map.',
    cta: 'Book a ride on Lift Me',
    schema: {
      '@context': 'https://schema.org', '@type': 'TaxiService', name: 'Lift Me Kenya', url: `${SITE}/kenya`,
      provider: org, areaServed: { '@type': 'Country', name: 'Kenya' },
      description: 'Car rides, boda rides, food delivery, parcel delivery, airport cabs, towing and group hire in Kenya. Pay with M-Pesa or cash.',
      availableChannel: { '@type': 'ServiceChannel', serviceUrl: `${SITE}/` },
    },
    sections: [
      { h2: 'What you can book', html: `<div class="cols">${[
        tile('Car rides', 'Lift Mini (small car), Lift (standard), Lift XL (6 seats) and Lift Premium.'),
        tile('Boda rides', 'Boda Electric — the cheapest way to beat the traffic — or a regular Boda.'),
        tile('Food delivery', 'Order and pay at any restaurant, hotel or shop, then a boda or car collects it for you. The courier photographs your sealed order at pickup and at your door, and hands it over with your code.'),
        tile('Parcel delivery', 'Send documents and parcels by boda or by car. The courier photographs the parcel at pickup and drop-off, and the receiver gives a code at hand-over.'),
        tile('Airport cabs', 'To and from JKIA, Wilson, Moi International (Mombasa), Kisumu and Eldoret, with room for luggage.'),
        tile('Towing', 'A flatbed tow truck when your car breaks down.'),
        tile('Group hire', 'A 14-seat shuttle van or a 33-seat bus for weddings, church, school trips and events.'),
      ].join('')}</div>` },
      { h2: 'Where Lift Me works', html: '<p>Lift Me works anywhere in Kenya — Nairobi, Mombasa, Kisumu, Nakuru, Eldoret, Thika and beyond. How quickly a driver comes depends on how many drivers are online near you.</p>' },
      { h2: 'Paying', html: '<ul><li><strong>M-Pesa</strong> — a payment prompt comes to your phone at the end of the trip; enter your PIN and you get an M-Pesa receipt.</li><li><strong>Cash</strong> — pay the driver directly.</li><li>The price is shown before you book. You can add a tip for your driver after the trip; all of it goes to the driver.</li></ul>' },
      { h2: 'Safety', html: '<ul><li>See your driver’s name, photo, rating, car and number plate before they arrive.</li><li>A ride PIN makes sure you get into the right car.</li><li>Share your live trip with family or friends.</li><li>Chat with or call your driver inside the app — your phone number stays private.</li><li>Every driver uploads their National ID, driving licence, PSV badge, insurance and vehicle logbook before they can drive.</li></ul>' },
      { h2: 'How to start', html: '<ol><li>Open <a href="/">rideliftme.com</a> on your phone — no download from an app store needed. You can add it to your home screen like an app.</li><li>Sign up with your phone number.</li><li>Enter where you are going, choose a car or boda, and confirm.</li></ol>' },
    ],
  }),

  'usa.html': page({
    path: '/usa',
    title: 'Lift Me USA — rides, airport cabs, food and package delivery in South Bend and Indianapolis, Indiana',
    description: 'Lift Me is a ride-hailing app starting in Indiana: South Bend and Indianapolis. Book a ride, an airport cab to South Bend, Indianapolis or Chicago O’Hare, food pickup from any restaurant, package delivery, towing or a group shuttle. Pay by card or cash.',
    h1: 'Rides and airport cabs in Indiana',
    intro: 'Lift Me is starting in the United States in South Bend and Indianapolis, Indiana. Book a ride in seconds, see the price before you go, pay by card or cash, and track your driver live.',
    cta: 'Book a ride on Lift Me',
    schema: {
      '@context': 'https://schema.org', '@type': 'TaxiService', name: 'Lift Me USA', url: `${SITE}/usa`,
      provider: org,
      areaServed: [{ '@type': 'City', name: 'South Bend, Indiana' }, { '@type': 'City', name: 'Indianapolis, Indiana' }, { '@type': 'Country', name: 'United States' }],
      description: 'Rides, airport cabs, food and package delivery, towing and group hire in Indiana. Pay by card or cash.',
      availableChannel: { '@type': 'ServiceChannel', serviceUrl: `${SITE}/` },
    },
    sections: [
      { h2: 'What you can book', html: `<div class="cols">${[
        tile('Rides', 'Lift Mini, Lift (standard), Lift XL (6 seats) and Lift Premium.'),
        tile('Airport cabs', 'To and from South Bend International, Indianapolis International and Chicago O’Hare, with room for luggage.'),
        tile('Food delivery', 'Already ordered and paid at a restaurant? A Lift Me car collects it and brings it to you, with photos at pickup and at your door.'),
        tile('Package delivery', 'Send a package across town by car, with photos at pickup and drop-off and a code at hand-over.'),
        tile('Towing', 'A flatbed tow truck when your car breaks down.'),
        tile('Group hire', 'A 14-seat shuttle van or a 33-seat bus for events, teams and trips.'),
        tile('Book later', 'Schedule a ride up to 7 days ahead — handy for early flights.'),
      ].join('')}</div>` },
      { h2: 'Where Lift Me works', html: '<p>Lift Me is starting in <strong>South Bend</strong> and <strong>Indianapolis</strong>, Indiana, and the app works anywhere in the United States. How quickly a driver comes depends on how many drivers are online near you.</p>' },
      { h2: 'Paying', html: '<ul><li><strong>Card</strong> — save a card once; you are charged automatically at the end of the trip and get a receipt.</li><li><strong>Cash</strong> — pay the driver directly.</li><li>The price is shown before you book. You can tip your driver after the trip; all of it goes to the driver.</li></ul>' },
      { h2: 'Safety', html: '<ul><li>See your driver’s name, photo, rating, car and license plate before they arrive.</li><li>A ride PIN makes sure you get into the right car.</li><li>Share your live trip with family or friends.</li><li>Chat with or call your driver inside the app — your phone number stays private.</li><li>Every driver uploads their driver’s license, vehicle registration and proof of insurance before they can drive.</li></ul>' },
      { h2: 'How to start', html: '<ol><li>Open <a href="/">rideliftme.com</a> on your phone — nothing to download from an app store. You can add it to your home screen like an app.</li><li>Sign up with your phone number.</li><li>Enter where you are going, choose a ride, and confirm.</li></ol>' },
    ],
  }),

  'drive.html': page({
    path: '/drive',
    title: 'Drive with Lift Me — earn with your car or boda in Kenya and the USA',
    description: 'Become a Lift Me driver in Kenya or the United States. Drive a car or a boda, choose when you work, see every trip’s price before you accept, keep 100% of tips and get a weekly statement. Apply in the app.',
    h1: 'Drive with Lift Me',
    intro: 'Earn with your car or boda, on your own hours. Lift Me connects you with riders and parcels near you in Kenya and the United States. Apply in the app — it takes a few minutes.',
    cta: 'Apply to drive',
    schema: {
      '@context': 'https://schema.org', '@type': 'WebPage', name: 'Drive with Lift Me', url: `${SITE}/drive`,
      publisher: org, creator: developer, about: { '@type': 'Thing', name: 'Becoming a Lift Me driver in Kenya and the United States' },
    },
    sections: [
      { h2: 'Why drive with Lift Me', html: `<ul><li>Work when you want: go online and offline with one tap.</li><li>See where the rider is going and the price before you accept a trip.</li><li>Rides, food and parcel deliveries, airport trips, towing and group hire — more kinds of work in one app.</li><li>Riders can tip after the trip, and you keep 100% of tips.</li><li>Your wallet shows every trip, commission and payment; a statement arrives every Monday.</li><li>Low commission: ${COMMISSION.kenya}% in Kenya, and none at all during your welcome offer.</li><li>Reminders before your documents expire, so you are never caught out.</li></ul>` },
      { h2: 'What you need in Kenya', html: '<ul><li>National ID</li><li>Valid NTSA driving licence</li><li>Valid PSV badge</li><li>Vehicle logbook</li><li>Valid PSV / commercial insurance certificate</li><li>A smartphone with internet and M-Pesa</li></ul>' },
      { h2: 'What you need in the United States', html: '<ul><li>Valid US driver’s license</li><li>Current vehicle registration</li><li>Proof of insurance for the vehicle</li><li>A smartphone with internet</li></ul>' },
      { h2: 'How to apply', html: '<ol><li>Open <a href="/">rideliftme.com</a> and sign up with your phone number.</li><li>Choose <strong>I want to drive</strong>.</li><li>Add your details, your vehicle and photos of your documents.</li><li>The Lift Me team checks your application and lets you know.</li><li>Once approved, go online and start receiving trips.</li></ol>' },
      { h2: 'Commission', html: `<p><strong>Kenya: Lift Me keeps ${COMMISSION.kenya}% of each fare and you keep ${100 - COMMISSION.kenya}%</strong> — the same for cars, bodas, food and parcel deliveries, airport trips, towing and group hire.</p><p><strong>Welcome offer (Kenya):</strong> no commission at all for your first ${COMMISSION.kenyaOffer.days} days or first ${COMMISSION.kenyaOffer.trips} trips, whichever comes first.</p><p><strong>United States:</strong> ${COMMISSION.usa.rides}% on rides, ${COMMISSION.usa.airportAndParcels}% on airport trips, food and parcel deliveries, ${COMMISSION.usa.shuttles}% on group hire and ${COMMISSION.usa.towing}% on towing.</p><p>Tips are never charged: you keep 100%.</p>` },
      { h2: 'Getting paid', html: '<p>Cash trips: you collect the fare from the rider. M-Pesa and card trips: your share goes to your Lift Me wallet. Lift Me’s commission and your earnings are shown on every trip and in your weekly statement.</p>' },
    ],
  }),
};

for (const [file, html] of Object.entries(pages)) {
  writeFileSync(new URL(`../public/${file}`, import.meta.url), html);
  console.log(`wrote public/${file} (${html.length} bytes)`);
}
