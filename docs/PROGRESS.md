# Lift Me — Progress

The owner asked for the whole app in one go instead of phase-by-phase, so Phases 1–8 were built together.

| Phase | Name | Status |
|---|---|---|
| 0 | Plan | DONE — `docs/PHASE_0_PLAN.md` |
| 1 | App, design and login | DONE |
| 2 | Database and prices | DONE (placeholder prices — owner must set real ones) |
| 3 | Driver sign-up and admin approval | DONE |
| 4 | Map, booking and fare estimate | DONE (needs Google keys to run) |
| 5 | Matching drivers and the trip | DONE |
| 6 | Payments (Cash + M-Pesa sandbox) | DONE (needs Daraja sandbox keys; live M-Pesa OFF) |
| 7 | History, ratings, earnings and admin tools | DONE |
| 8 | Testing and getting ready for a pilot | DONE in code — see `docs/LAUNCH_CHECKLIST.md` for what's left |

## Driver ID both sides + bank details — live 2026-12-08

- Documents: Kenya now asks for **National ID — front** and **National ID — back**; the USA for
  **Driver's License — front** and **— back**.
- New application step **Bank details** (required to submit): tap a common bank or type one, branch (Kenya),
  account holder's name, account number (typed twice), routing number (USA, 9 digits), optional M-Pesa number
  (Kenya). No card photos: the back of a card shows the security code (CVV), which no business may store.
- Approved drivers can change them in Account → Bank details; a change is flagged on Admin → Drivers → (driver)
  until an admin taps "Checked". Account numbers are masked until "Show number".
- Table `driver_payout_details` (driver + admins only), functions `save_payout_details`, `admin_mark_payout_checked`.
  Migration `20261208000002_driver_id_back_and_bank.sql`.

**All driver accounts cleared 2026-12-08** (at the client's request): Test Driver One, felix ndambiri, JOE and
Joseph Ndungu were deleted with their trips and wallet history, so everyone signs up again from scratch.
Test Driver One (+254700000011, code 123456) was re-created and approved for the automatic tests.
Later the same day the 4 remaining real passenger accounts (Felix's two emails, Joseph's email and Joseph's
+1 574 555 0101) were deleted too. Only the test accounts remain: Test Passenger (+254700000001),
Test Driver One (+254700000011) and Test Admin (+254700000099). There is no real admin until Joseph signs up
again with email and his role is switched to admin.
Their old document photos (4 folders in `driver-documents`, 6 in `delivery-proofs`) are still in Storage:
Supabase won't let SQL delete files, so remove them in Supabase → Storage when convenient.

## Food delivery + proof of delivery — live 2026-12-08

Courier service, Kenya and the USA. The customer orders **and pays** at any restaurant, hotel or shop
themselves, then books Lift Me to collect it. Lift Me charges only the delivery fee.

- Ride types: **Food by Boda** (Kenya) and **Food by Car** (both). Done by ordinary bodas and cars.
  PLACEHOLDER fees (change in Admin → Pricing): Nairobi boda 70 + 25/km + 2/min, min 120; car 150 + 40/km + 3/min,
  min 250 (12%). Indianapolis car $4 + $1.20/mi + $0.20/min, min $8 (20%).
- Booking asks: place name, order number (or the name on the order), what was ordered (optional),
  receiver (optional), "Leave at the door", and "I have already paid". Your current location fills the drop-off.
- Proof steps, for food **and** parcels (the old one-tap Start/Complete no longer work for deliveries):
  1. Pickup: courier takes a photo, must be within 400 m of the pickup (GPS); food: ticks "bag is sealed";
     parcels: also the sender's PIN.
  2. Drop-off: second photo, within 400 m of the drop-off, receiver's 4-digit code
     (food "left at the door": no code, the photo is the proof).
  3. Customer sees a live timeline with both photos; admins see photos, GPS distance and a map link
     on Admin → Rides → (ride). Photos are private (bucket `delivery-proofs`).
- Notifications: "Courier at <restaurant>", "Order picked up 🍲", "Delivered ✅".
- Radius can be changed with the setting `proof_radius_m` (default 400).
- Migration: `20261208000001_food_delivery.sql`. Tests: `ride_codes.test.sql`, `services.test.sql`, e2e journeys.

## Web app (PWA) — branch `pwa`
- Brand changed to taxi yellow + black and the client's LIFTME logo ("Move smarter."); icons generated from it.
- Installable web app: manifest, icons, service worker (app files only, offline page), install button (Android/desktop)
  and Add-to-Home-Screen steps (iPhone). Netlify config in `netlify.toml`. See docs/SETUP.md §9.
- Fixed: admin dashboard crashed (blank page) on the web.
- Phone login works with Supabase test numbers (no SMS provider yet). Test admin: 0700 000 099.

## Multi-country ("markets") — Part A, applied to the live project 2026-11-20
- Database migration `20261120000001_markets.sql` (markets, market_prices, market on areas/quotes/rides/drivers,
  per-country documents, per-market fares/commission/earnings/admin totals). Tests: `supabase/tests/markets.test.sql`.
- Edge Functions places / get-quote / mpesa-stk-push redeployed (search per country, no cross-market trips,
  M-Pesa only for KES).
- App: phone country picker (+254 / +1), money per currency (KES whole, USD cents), km/mi, payment methods and
  emergency numbers per market. Admin: market switcher, per-market Pricing, new Markets page, move driver market.
- Not done (needs the client): Stripe card payments, US SMS registration, US driver checks/insurance.

## Indianapolis test market (client is based in Indiana) — live since 2026-11-20
- Migration `20261120000002_indianapolis_test_market.sql`: market `indianapolis` (USD cents, miles, +1, 911,
  America/Indiana/Indianapolis, cash only, 15% commission), service area ≈ Marion County (downtown, airport,
  Speedway, Broad Ripple; not Carmel), PLACEHOLDER prices, US driver documents (licence, registration, insurance).
- To log in with a US number before a US SMS sender exists, add a Supabase test number, e.g. 13175550100=123456.

## Live Supabase project
- Project **lift-me** (`sfvnchzihitdpblnjfvv`), Frankfurt (eu-central-1), free plan — created 2026-11-16.
- All 6 migrations applied; RLS on all 18 tables; private `driver-documents` bucket; realtime on rides/offers/locations/payments; `no_driver_found` job runs every minute.
- Edge Functions deployed: `places`, `get-quote`, `mpesa-stk-push` (login required) and `mpesa-callback` (no login; protected by its secret).
- `.env` (git-ignored) points the app at this project.
- Still needed from the owner: Edge Function secrets (Google server key, M-Pesa sandbox keys, callback secret), phone/SMS provider + test numbers, first admin.

## Not yet tried end-to-end
Everything was checked locally:
- lint, typecheck and unit tests,
- the database migrations and security tests on Postgres 16 + PostGIS,
- the Edge Functions type-checked with Deno,
- web and Android bundles built.

Still to try once the owner has created the Supabase project and keys:
- SMS login,
- Google calls,
- M-Pesa sandbox.

## Small deviations from the plan
- The passenger, driver and admin dashboards are the folders `src/app/passenger`, `src/app/driver` and `src/app/admin`, not route groups. Passengers and drivers both have a "Home" and an "Account" tab, and route groups can't hold two screens with the same address.
- On iPhone in Expo Go the map is Apple Maps. Google is still used for search, routes and prices. Android always uses Google Maps.

## Suggested later (not needed for the pilot)
Driver payouts via M-Pesa B2C (needs the client's live M-Pesa account) and a cheaper SMS route (Africa's Talking).
Decided 2026-12-03: no Kiswahili translation; the app stays in English only.

## Push notifications (web) — live 2026-11-20
- Migration `20261120000003_push_notifications.sql`, Edge Function `push-send`, service worker push handlers,
  "Turn on notifications" card. Server pipeline verified live (trigger → pg_net → function → web push; dead
  devices removed). Verified on a real iPhone (Home Screen app): test alert, "New ride request", accept from
  the alert, "Ride cancelled". Android Chrome still to try.

## Free maps (no Google needed yet) — live 2026-11-21
- Web map: MapLibre + OpenFreeMap. Address search: Photon on the device (server hands over countries + centre).
  Routes: OSRM in get-quote with a ~20 km/h city floor; straight-line estimate if OSRM is down.
- Booking tested end to end through the screens on the live project (CBD → Sarit Centre, 3.7 km, real prices).


## Ride types: bodas + car sizes — live 2026-11-21
- Migration `20261121000002_vehicle_types.sql`: Boda Electric, Boda, Lift Mini, Lift, Lift XL, Lift Premium
  (`pricing.vehicle_kind`, `is_electric`, `can_take`). Bodas Nairobi only; PLACEHOLDER prices.
- Matching uses `can_take` (electric boda also takes fuel boda trips; XL takes Lift + Mini; cars never get bodas).
- Drivers pick their type in onboarding; admins can change it ("Save category"). Tests: `vehicle_types.test.sql`.
- Verified live on a real iPhone: Boda Electric request → "New boda request 🏍️" in ~1 s → accept → cancel alert;
  a Lift Mini request was not offered to the boda rider.
- Fixed: bottom tab labels were cut off on phones.

## New home: https://rideliftme.com (Cloudflare) — live 2026-11-22
- Web app hosted on Cloudflare Workers (static assets) in the developer's Cloudflare account, built from branch `pwa`
  on every push (`npm run build:web`, `npx wrangler deploy`, settings in `wrangler.jsonc`, headers in `public/_headers`).
  No "Powered by Netlify" badge. Domain rideliftme.com + www bought 2026-11-22 on Cloudflare (owner details: client).
- Can move to the client's Cloudflare account after 2026-12-02 (Cloudflare blocks moves for 10 days after purchase).
- liftme.pro (client's account) not used yet — plan: forward it to rideliftme.com.
- Speed: fonts subset to WOFF2 (7.7 MB -> 0.6 MB), per-set icon imports; first load on slow 3G 9.9 s -> 6.2 s.
- Verified on real phones: iPhone (driver) + Android Chrome (passenger) notifications; boda request -> accept ->
  "driver on the way". Drivers must keep the app open on screen (web apps can't send location in the background).
- Netlify site (liftmerides.netlify.app) is retired: its free credits ran out and deploys are paused.

## Driver money (wallet) — live 2026-11-22
- Migration `20261122000001_driver_wallet.sql`: `driver_ledger` (permanent entries) + `drivers.wallet_balance`.
  Cash trip completed -> driver owes the commission (charged at completion, not only on "cash received");
  M-Pesa paid -> Lift Me owes the driver their share. Admin records payouts / driver payments / corrections.
- Per-city debt limit (Nairobi KES 1,000, Indianapolis $50) and "how to pay" text, in Admin -> Markets.
  Over the limit: taken offline, alerted, can't go online, no ride offers until they pay.
- App: wallet card + money history in driver Earnings, warning on driver Home, Admin -> Driver money (list +
  per-driver page with record form). Tests: `supabase/tests/driver_wallet.test.sql`.
- Not yet automatic: drivers paying by M-Pesa from the app (STK push) and payouts by M-Pesa B2C — need the live Paybill.

## Exit question + auto-offline — live 2026-11-22
- Web app: phone Back on a main screen asks "Exit Lift Me?" (src/features/pwa/ExitGuard.tsx); admin Log out asks too.
- Migration `20261122000002_auto_offline.sql`: every minute, online drivers with no trip whose app sent no
  location for `auto_offline_seconds` (150 s) are set offline and notified. Test: `auto_offline.test.sql`.

## Error alerts (Sentry) — code live 2026-11-22, switched on when EXPO_PUBLIC_SENTRY_DSN is set
- Website: small errors-only Sentry file served from our domain (`/sentry.js`, 28 KB gzipped, built by
  `scripts/build-sentry-web.mjs`), loaded after start-up (`src/lib/monitoring.web.ts`). Phone apps: `@sentry/react-native`
  (`src/lib/monitoring.ts`, version ~8.28 as Expo SDK 58 expects).
- Privacy (`src/lib/monitoringScrub.ts`): only the anonymous account id + role; addresses lose their query; phone
  numbers hidden. Admin Overview has "Send a test error".
- To switch on: Cloudflare -> lift-me Worker -> Settings -> Build -> Variables: EXPO_PUBLIC_SENTRY_DSN, then rebuild.

## Privacy Policy + Terms of Use — live 2026-11-22 (DRAFT, lawyer review needed)
- Public pages https://rideliftme.com/privacy and /terms (no login). Text in `src/features/legal/content.ts`
  (company name TODO, LEGAL_IS_DRAFT=true shows a "Draft" note). Linked from the welcome screen and Account.
- Needs before launch: lawyer review in Kenya + Indiana, registered company names.
- support@rideliftme.com works (Cloudflare Email Routing, forwards to the developer's inbox; receive only) since 2026-11-22.

## Whole countries + South Bend test city — live 2026-11-23
- Migration `20261123000001_nationwide_markets.sql`: markets renamed Kenya / United States (codes still `nairobi` /
  `indianapolis`), service areas = whole countries (Natural Earth borders), centres Nairobi + South Bend, IN.
  Live: the borders were loaded by the database from rideliftme.com/geo/*.wkt (same files as in the migration,
  checksums matched), then those files were removed from the site.
- Bodas can only be priced in Kenya (`pricing.countries` + trigger). US: Lift Mini, Lift, Lift XL, Lift Premium
  (Mini and XL prices are placeholders). Test: `nationwide.test.sql`.
- US test numbers (add in Supabase Auth -> Phone -> test numbers): passenger 15745550101, driver 15745550102 (OTP 123456).

## Email login — code live 2026-11-24 (needs Resend SMTP in Supabase to work for real users)
- Welcome: "Continue with email" (6-digit code by email) + "Use my phone number instead" (hidden when the
  Cloudflare build variable EXPO_PUBLIC_PHONE_LOGIN=off; /phone still works for test numbers).
- An existing account with that email opens; a new email creates an account (choose passenger / driver).
- Account: add/change email with a code (same account opens with phone or email); email users add a
  contact phone. Driver applications need a phone (sets the driver's country); checked on the server too.
- Migrations `20261124000001_email_login.sql`, `20261124000002_submit_requires_phone.sql`; test `email_login.test.sql`.
- Supabase setup needed: SMTP = Resend; email templates "Magic Link" and "Change Email Address" must show
  {{ .Token }}; email OTP length 6.
- 2026-11-24: Welcome now has "Sign up" and "Log in". Email and phone screens have Log in / Sign up tabs and check
  first (`account_exists`, migration `20261124000003_account_lookup.sql`): log in with an unknown email/phone ->
  "no account" + Sign up instead; sign up with a known one -> "already have an account" + Log in instead.
  Resend verified (records added by hand in the developer's Cloudflare account); email codes working.

## Admin email notices — live 2026-11-24 (needs Supabase secret RESEND_API_KEY)
- Emails the admin team (setting `admin_notify_emails`, default support@rideliftme.com) when a driver submits an
  application or someone sends a help report (safety = URGENT). Migration `20261124000004_admin_email_notices.sql`,
  Edge Function `admin-notify` (Resend API), test `admin_notify.test.sql`. Admin Overview: recipients, test, recent.

## Card payments (Stripe, USA) — live 2026-11-24 in TEST mode (developer's Stripe test account)
- Passenger: Account → Payment → add a card (Stripe's secure form on rideliftme.com; card numbers go straight to
  Stripe). Booking in the US: Card is chosen automatically when a card is saved (Cash still offered).
- At the end of the trip the database hands the payment to `stripe-charge`, which charges the saved card once
  (idempotency key per attempt). Declined → passenger sees "Try again / Use a different card / I'll pay cash".
  Driver sees "charged automatically"; Cash received only appears if the card failed. Paid card trips add the
  driver's share to Driver money. If cash is confirmed while a charge is running, the card charge is refunded.
- `stripe-webhook` (backup confirmation from Stripe): set up 2026-11-24, signature checked, test event answered 200.
- Secrets: STRIPE_SECRET_KEY (Supabase). Public key: EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY (.env + Cloudflare build vars).
- Full US trip 2026-11-24: Joseph booked Four Winds Field → Notre Dame Stadium ($7.10, card), JOE (approved,
  driven by a script because the tester is in Kenya) accepted, arrived, started, completed; card charged
  automatically; JOE's Driver money +$6.03 (85%).
- Tested live: Visa 4242 saved and charged $6.50; decline card 0341 → failed screen → new card → Try again → paid.
- At launch: client creates his own Stripe account (business details, bank), swap both keys + webhook secret.

## Commission per ride type + welcome offer for new drivers — live 2026-11-27
- Admin → Pricing: each ride type can have its own commission % (empty = the country's rate), e.g. Kenya cars 12%,
  bodas 10%. The country card has "Launch offer for new drivers": no commission for their first N days and/or
  first N trips (0 = off; both = whichever ends first), counted from the driver's first approval.
- Drivers see "Welcome offer: Lift Me takes no commission …" on Home and Earnings; trips under the offer show
  "Lift Me commission (welcome offer): None" and add nothing to what they owe on cash trips.
- Set 2026-11-27 (client agreed): Kenya cars 12%, bodas 10% (country default 12%), offer 60 days or 100 trips.
  USA unchanged: 15%, no offer.
- 2026-12-07 (client): Kenya 12% on every ride type (bodas, shuttles, airport, parcels too). USA unchanged
  (15% rides, 20% airport/parcels, 12% shuttles, 15% towing). Rates are published on /drive (COMMISSION in
  scripts/make-info-pages.mjs): update there too if they change in Admin -> Pricing.
- Website footers and the home page credit the developer (Felix Ndambiri, linked to LinkedIn) for search engines.

## Drivers pay with M-Pesa in the app — live 2026-11-28 (sandbox)
- Earnings → "Pay now with M-Pesa" (Kenya, when the driver owes): amount (default: all owed) + number → M-Pesa
  prompt → once Safaricom confirms (callback or the every-minute re-check), a 'driver_payment' entry clears the
  balance automatically and the driver gets a "Payment received" notification. No admin step.
- Table driver_mpesa_payments (driver reads own; written only by Edge Functions); function mpesa-driver-pay;
  mpesa-callback and mpesa-reconcile handle both trip and driver payments.
- Tested on a real phone 2026-11-28: first prompt cancelled (recorded as failed), second paid KES 5 → balance 0,
  ledger entry with the M-Pesa receipt.

## Cancellation fees + promo codes — live 2026-11-28 (fee OFF until the client sets it)
- Admin → Pricing → country card → "Cancellation fee": amount (0 = off), free minutes after a driver accepts
  (default 2), minutes a driver must wait before "Passenger didn't show up" (default 5).
- Late cancel / no-show → fee charged by card (automatic) or M-Pesa (passenger taps Pay), never cash; driver gets
  it minus commission once paid; passenger can't book again until paid (Home shows "Unpaid cancellation fee");
  admin can waive it on the ride page (reason saved in the audit log).
- Admin → Promo codes: % off, optional cap per ride, first ride only, total + per-rider limits, end date, on/off.
  Riders tap "Have a promo code?" when choosing a ride; prices show the discount. Lift Me pays the discount, the
  driver earns on the full fare (cash trips: Lift Me owes the driver the difference in Driver money).
- Tested live 2026-11-28: code preview + booking with a code; late cancel → KES 50 fee; booking blocked until
  paid; all screens checked in a browser. Test fee removed and LIVETEST code turned off afterwards.
- Client to decide: fee amounts (e.g. KES 100 / $5?) and the first launch promo code.

## Supabase new API keys — done 2026-11-29
- The app already used the publishable key (sb_publishable_…). All Edge Functions now use the new secret key
  (SUPABASE_SECRET_KEYS["default"], sb_secret_…) with the legacy service_role key only as a fallback
  (_shared/common.ts serverKey). Supabase turns the legacy keys off at the end of 2026.
- `health` function (admins only) reports yes/no: new key in use, database and login checks working.
- Database → functions calls use our own x-push-secret header, not Supabase keys, so nothing else changes.
- Later (optional): Supabase → Settings → API Keys → deactivate the legacy keys once nothing else uses them.

## Driver document expiry — live 2026-11-29
- Licence, PSV badge, insurance (Kenya) and licence, registration, insurance (USA) have expiry dates. New
  applications need the dates; an expired document blocks submitting and going online.
- Daily at 09:00 Kenya: push reminders 14 and 3 days before; on expiry the driver is taken offline and told;
  one email to the admin team listing expired / expiring documents (admin-notify kind documents_expiring).
- Approved drivers: Account → My documents (add a missing date once, or upload a renewed copy with its new
  date; files must be named renewal-…, the only uploads approved drivers may make). Both flag the document
  "Renewed: please check" on the admin's driver page, with a Checked button.
- Driver Home shows a card when a document is expired, expiring within 14 days or missing its date.
- Existing documents have no date yet: they keep working; drivers are asked to add it.
- Tested live 2026-11-29 with the Kenyan test driver (licence date added; PSV badge renewed with a test file).

## Business dashboard — live 2026-11-29
- Admin → Overview → Business: last 7 / 30 days, 13 weeks or 12 months vs the period before — completed trips,
  trip value, Lift Me earnings, paid to drivers, new riders/drivers, % of requests completed, promo cost and
  cancellation fees; bar chart per day/week/month (trips / value / earnings, tap for exact value, Table view);
  trips by ride type; top 5 drivers. Function admin_business_stats (admins only), in the market's time zone.

## Google Search Console — done 2026-11-29
- rideliftme.com verified as a Domain property (TXT record in the developer's Cloudflare — keep it); sitemap.xml
  submitted. To do: add the client as Owner (Settings → Users and permissions).

## Invite friends (referral codes) — live 2026-11-29 (OFF until the client sets the amounts)
- Every passenger has a personal code (e.g. JOSEPH4821) under Account → Invite friends, with a Share button.
- A friend enters it in the "Have a promo code?" box on their **first** ride and gets the friend discount.
- When the friend finishes that ride, the inviter gets a one-use THANKS###### code (90 days), a push
  notification, and a one-tap "Use my reward" button when booking in that country.
- Admin → Pricing → country card → "Invite friends": friend % and limit, inviter % and limit. 0% = off.
- Admin → Promo codes lists only admin-made codes (invite and reward codes are hidden there).
- Lift Me pays both discounts (the driver's commission is still worked out on the full fare).

## Scheduled rides (book for later) — live 2026-11-29
- On "Choose your ride": **Now / Later**, then a day (today to 7 days ahead) and a time (every 15 min, at least 30 min away).
- The price is fixed at booking. Riders can have up to 3 bookings, shown on Home ("Booked rides") and in Rides.
- Reminder push 1 hour before. About 15 minutes before pickup the system starts finding a driver like a normal
  request and keeps trying until 5 minutes after the pickup time. Drivers see "Booked ride: pickup <time>".
- Free to cancel while booked. If no driver accepts, the rider is told. If the rider is on another trip, the booking closes.
- Settings (table `settings`): schedule_min_minutes 30, schedule_max_days 7, schedule_max_per_passenger 3,
  schedule_dispatch_minutes 15, schedule_search_after_minutes 5, schedule_reminder_minutes 60.

## In-app chat (rider ↔ driver) — live 2026-11-29
- "Message" button next to "Call" on both sides while a driver is assigned (on the way, arrived, on trip),
  with a red count of unread messages. Quick replies ("I'm here", "Coming out now"…). "Seen" when read.
- Each message sends a push that opens the chat. Live updates via Supabase Realtime.
- Read-only after the trip ends. Only the two people (and admins, on Admin → Rides → ride) can read it.
- Max 500 characters, 15 messages a minute. Messages can't be edited or deleted (kept for complaints).

## In-app calls over the internet (rider ↔ driver) — live 2026-11-29
- **Call** button (next to Message and Phone) while a driver is assigned; also at the top of the chat.
- Incoming-call screen with Answer / Decline opens by itself when the app is open; otherwise a push
  "Incoming call" opens it. Rings 45 s, then "Missed call" (push + shown in the chat). Mute, hang up, timer.
- Voice goes phone-to-phone (WebRTC). Connection details travel on a PRIVATE Realtime channel `call:<id>`
  that only the two people on the call can join (tested: other accounts are refused).
- Relay for mobile networks: Edge Function `call-ice` turns a Cloudflare TURN key into short-lived credentials.
  Secrets CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_KEY_API_TOKEN saved 2026-11-29 (developer's Cloudflare account,
  Realtime → TURN Server → lift-me-calls); credentials verified. **At handover: create a TURN key in the client's
  Cloudflare account and replace both secrets**, then cancel Realtime on the developer's account.
- Web only (the phone-store apps would need a native calling library). The normal "Phone" call stays as backup.

## Fixes after real-phone testing — 2026-11-30
- Calls: the site's Permissions-Policy blocked the microphone (`microphone=()`), so Android couldn't answer → now `(self)`.
- Blank call buttons: icon fonts kept their old file name after new icons were added, and phones cache them for a
  year → the build now renames each shrunk font by its content (and updates the code files that point to it).
- Android drivers got no requests: Android browsers only report location when the phone moves, so a waiting driver
  went "stale" after 2 min → a 20-second "still here" location update while online (fresh GPS reading every ~minute).
- Android speed: map drawn at max 2x pixel density (was up to 3x) and no tile fade; all screens' code is preloaded in
  the background a few seconds after start (dist/precache.json), skipped on Data Saver.
- Call screen: green Answer (pulsing) and red hang-up buttons like a phone.

## New passenger home + more services — live 2026-11-30
- Home: map on top, sheet with Where to?, saved places (+ / Home / Work / favourites), "Get around" (Ride, Boda in
  Kenya, Book later) and "More services" (Package delivery, Airport cab, Towing, Group hire), with Lift Me's own
  colourful illustrations (src/components/ServiceArt.tsx). Tabs: Home, Activity, Wallet, Services, Profile.
- Services are ride types with `pricing.service` (ride / delivery / airport / towing / group):
  Parcel by Boda (KE), Parcel by Car, Airport Cab, Airport XL, Tow Truck, Shuttle Van (14), Shuttle Bus (33).
  Who can take them: bodas → parcel_boda; cars → parcel_car; Lift/XL/Premium → airport_cab; XL → airport_xl;
  tow trucks, vans and buses are their own vehicle types (drivers can register them).
- Each service asks for its details (receiver + phone + item; flight + bags; car + problem; group size), checked by
  the server (`clean_service_details`) and shown to the driver on the request and during the job.
- Commissions (Admin → Pricing): delivery 15% KE / 20% US · airport 15% / 20% · towing 12% / 15% ·
  group hire 10% / 12% · cars 12% KE · bodas 10% KE. New-driver free period applies to all.
- **Prices for the new services are placeholders** — the client must set real ones in Admin → Pricing.
- Airports list (table `airports`): JKIA, Wilson, Mombasa, Kisumu, Eldoret; Indianapolis, South Bend, Chicago O'Hare.
- Saved places (table `saved_places`, private to each user): Profile → Saved places, or the Home/Work chips.

## Safety codes + fixes — live 2026-12-02
- **Ride PIN:** every ride gets a 4-digit PIN (table `ride_secrets`, readable only by the passenger/admins). The rider sees
  it above the map while the driver is on the way; the driver types it to start (`start_trip_with_pin`). `start_trip`
  without a PIN is refused (`ride_pin_needed`) where the country requires it.
- **Delivery code:** package deliveries get a 4-digit code for the receiver; the sender sends it by WhatsApp/SMS from the
  trip screen; the driver types it to finish (`complete_delivery`). The old body is `complete_trip_unchecked` (internal).
- 10 wrong tries lock that code (driver contacts support). Admin → Pricing → country: switches for both (on in KE + US).
- Fixed: signed-out screens never received their data (start-up "no session" wiped loading queries).
- Fixed: finishing a trip showed "Something went wrong" (home + summary opened the same live channel name).
- Tests: `ride_codes.test.sql`; run_local.sh switches the codes off for the older tests.

## Drivers pay by Paybill + cash-trip owed amount — live 2026-12-02 (sandbox; hidden until the Paybill number is set)
- **After each cash trip** the driver gets a notification ("KES X commission on your cash trip. You now owe Lift Me KES Y")
  and the trip summary shows the commission added and the new total owed (or "no commission" on the welcome offer).
- **Paying by Paybill:** Earnings shows Lift Me's Paybill number and the account number = the driver's phone (07…).
  Safaricom calls `paybill-confirm`; `record_paybill_payment` finds the driver by that phone, lowers the balance and
  sends "Payment received ✅". Duplicate callbacks are counted once.
- **Wrong account number:** the payment waits in Admin → Paybill payments; the admin types the driver's phone to assign it.
- **To switch on:** Admin → Pricing → Kenya → "M-Pesa Paybill for drivers". Then register the URLs once on the live Paybill
  (`paybill-admin` action `register`) — needs the client's Paybill and live Daraja keys (M-Pesa is sandbox-only for now).
- Tested: DB tests; sandbox URL registration accepted by Safaricom; live matching + push checked on the test driver (then reversed).

## Security check — done 2026-12-03
- Closed unneeded table rights (TRUNCATE/TRIGGER/REFERENCES) for app roles, also for future tables; signed-out visitors
  cannot write anything; internal trigger helpers cannot be called. Added HSTS (browsers always use https).
- Checked: RLS on every table, every server function checks a login or a secret, the only file bucket (driver documents) is private.
- `supabase/tests/security.test.sql` keeps these from coming back.
- Accepted on purpose: `account_exists` is callable signed-out (login needs it); shared-trip links work signed-out (by token).
- For the client: turn on **Authentication → "Leaked password protection"** in Supabase (one switch).
- Not yet: a Content-Security-Policy header (needs care with maps, Stripe and Sentry).

## Lost items — live 2026-12-03
- Up to 7 days after a finished trip the rider taps "Left something behind?", describes it; the driver gets a notification
  and answers "I found it" / "Not in my vehicle" (with a note). While open, the trip chat reopens so they can arrange the
  return; "I got it back" closes it. Admins see it in Reports (a support report is filed too).
- Rules in `20261203000002_lost_items.sql`; DB tests + an end-to-end journey.

## Busy-time pricing — live 2026-12-03 (OFF in every market)
- When many riders near a pickup ask for prices and few drivers are free there, the price goes up in steps of ×0.2, up to
  a cap (default ×1.6). Riders see "Busy" on the options and the multiplier on the receipt. Scheduled rides, towing
  and group hire are never affected. The price is fixed when the rider sees it (same as normal fares).
- **To switch on:** Admin → Pricing → pick the market → "Busy-time pricing" (set the cap and how many riders count as busy).

## Speed on a budget phone — done 2026-12-03
- Measured with `npm run test:speed` (budget Android, slow 4G, CPU 4× slower). Time until the screen is usable:

  | Screen | Before | After |
  |---|---|---|
  | Login, first visit | 5.0 s | 4.6 s |
  | Rider home, first visit | 7.6 s | 6.6 s |
  | Rider home, return visit | 2.2 s | 2.3 s (no change; already cached) |

- Removed the `zod` library (its language packs alone were ~290 KB of every first load); forms use the small
  `src/lib/formRules.ts` instead. First download is ~100 KB smaller.
- `scripts/preload-first-screen.mjs` tells the browser about the first screen's files up front, so it no longer
  fetches them one after another.
- What is left is mostly the core app code (Expo Router, React) and waiting for the server's answers.

## Tips, messages, weekly statements, fraud checks, accessibility — live 2026-12-03
- **Tips** — after a finished trip (up to 3 days) the rider can tip by M-Pesa or saved card. Quick amounts per market
  in Admin → Pricing ("Quick tip amounts"; KES 50/100/200, USD 2/3/5). The whole tip goes to the driver's wallet
  (ledger kind `tip`), and the driver gets a push. M-Pesa tips are sandbox until the live Paybill keys are added.
- **Admin → Messages** — send a short message to drivers, online drivers, riders or everyone (one market or all).
  Arrives as a push and as a yellow banner on the home screen for 7 days (can be closed). Logged in admin actions.
- **Weekly statements** — every Monday from 08:00 local time each driver gets last week's statement
  (trips, fares, earnings, commission, tips) and a push; Driver → Earnings → "Weekly statements".
- **Admin → Fraud checks** — read-only warnings (same rider + driver too often, very short trips, cancellation-fee
  farming, many driver cancellations, referral rings, promo-heavy drivers) with advice. Nothing is blocked
  automatically. The test rider/driver show up because the automatic tests make many quick trips between them.
- **Accessibility** — axe-core (WCAG 2.2 AA) scan of 16 screens + 200% zoom: fixed login tabs for screen readers,
  WhatsApp/Email button contrast, welcome logo at large zoom. Now 0 problems. Re-run: `npm run build:web && npm run test:a11y`.

## Receipts, downloads, demand map — live 2026-12-04
- **Shareable receipts** — every finished trip's receipt (rider, driver, admin) has "Share receipt" (WhatsApp, SMS,
  email… through the phone's Share sheet) and "Save as PDF" (website: a clean one-page receipt in the print window).
  Shows receipt number, rider, driver + plate, paid tip and the year — good for work expense claims.
- **Admin → Downloads** — rides, payments, driver money, drivers or tips as a CSV file (opens in Excel / Google Sheets),
  for one market or all, this/last month, 7/30 days or this year. Money in normal units, local times. Every download
  is recorded in admin actions (files contain names and phone numbers). `admin_export` in 20261205000001.
- **Admin → Demand map** — heat map of where people ask for rides (or only the missed ones nobody took), drivers online
  now, busiest hours (local time) and busiest pickup places, for 7/30/90 days. Pickups grouped into ~110 m squares.
  `admin_demand` in 20261205000002. Website only.
- Not checked with a real admin login (no test admin account): screens checked in the browser with sample data,
  database functions checked by tests and on the live data.

## New logo + pink colours — live 2026-12-04
- Client's new logo: pink "LIFT" + white "ME" on black (assets/brand/logo-source.png). `python3 scripts/make-brand-assets.py`
  rebuilds every logo and icon from it (welcome + loading screens, app icons, favicon, share picture). No separate
  symbol exists, so the icons show the whole logo on black.
- App colour is now Lift Pink `#DB006E` (slightly deeper than the logo so white text on it is readable), `brandOnDark`
  `#FF4FA3` for pink on black, `onBrand` white for text on pink. Accessibility scan: 0 problems.
- Share picture URL has `?v=2` so WhatsApp/Facebook fetch the new one. The "Move smarter." slogan stays in the
  website text; it is no longer in the logo.

## Information pages for Google — live 2026-12-04
- rideliftme.com/kenya, /usa and /drive: plain HTML pages (300–400 words each) that search engines and AI assistants
  read without running the app. Google's crawler saw only ~25 words on the home page before (the welcome screen).
- Made by `node scripts/make-info-pages.mjs` (writes public/kenya.html, usa.html, drive.html — edit the script, not the
  HTML). Each has its own title, description and structured data (TaxiService / WebPage). Linked from the welcome
  screen, the home page text and each other; listed in the sitemap. The offline helper (sw.js INFO_PAGES) never
  mixes them up with the app.
- Next (client): Google Business Profile, Facebook/Instagram pages, Kenyan directories → then add them to the
  site's structured data as `sameAs`.

## Google Maps switched on — live 2026-12-05
- Client's Google Cloud project "LIFT ME" (lift-me-515711). The developer's Gmail has Service Usage Admin + API Keys
  Admin + Viewer there (no billing access). Enabled: Places API (New), Routes API, Geocoding API.
- Key "Lift Me server": API restrictions = only those 3 APIs; application restriction None (Edge Functions have no
  fixed IP). Stored only as the Supabase secret GOOGLE_MAPS_SERVER_KEY.
- Checked live: search (Nairobi + Indianapolis), place details, pin address, and fares now use Google (traffic-aware
  times). CBD→Sarit 3.9 km/17 min, CBD→JKIA 15.6 km/25 min, Downtown Indy→IND 22.1 km/19 min.
- Map pictures stay on free OpenFreeMap. The markets' traffic_factor is now only used if the key is removed.
- To do: daily quotas per API (developer can set them); budget alert (client — needs billing access); before
  2027-02-23 the client upgrades the trial to a paid billing account or Maps stops.

## Business email addresses — live 2026-12-07 (Cloudflare Email Routing, free, receive-only)
- In the developer's Cloudflare account (rideliftme.com -> Email -> Email Routing). Catch-all: off (drop).
- support@rideliftme.com and info@rideliftme.com -> rideliftmeapp@gmail.com (the business inbox, recovery = client).
- joseph@rideliftme.com -> the client's own Gmail (he is the admin). Private: never shown in the app or site.
- Public: support@ (Help screen, legal pages, website). info@ shown on the website footers as "Business
  enquiries" and in the structured data (sales contact). US support phone/WhatsApp: +1 574 361 4396.
- Forwarding only: replies come from Gmail. For sending as @rideliftme.com, the client chooses Google Workspace
  (~$7/user/month, aliases free) or Zoho Mail (free); then turn routing off and add their MX/SPF records.
  Keep Resend's records (login emails) when changing DNS. Rules must be recreated if the domain moves accounts.

## Waiting on someone (as of 2026-11-24)
- **M-Pesa (Kenya)** — chosen 2026-11-27: Lift Me's own Safaricom Paybill, settling into the client's Equity Bank
  business account. Needs the Kenyan business registered first. Sandbox tested end to end 2026-11-28: boda trip, STK prompt on a
  real Safaricom phone, PIN, callback + status check, paid with receipt.
  Payments left waiting (no callback) are re-checked every minute by `mpesa-reconcile` (status query); after
  15 minutes with no answer they are marked failed so the passenger can retry or pay cash.
- **SMS for real phone logins** — client to choose Twilio Verify (recommended to start) and upgrade Twilio.
- **Client admin account** — client signs up with nderitondungu@gmail.com, then switch his role to admin.
- **Stripe** — LIVE since 2026-12-11: Rideliftme account, restricted key (rk_live, "Full access except sensitive operations") in STRIPE_SECRET_KEY, webhook "Lift Me app" (Snapshot, 2 events) in STRIPE_WEBHOOK_SECRET, Cloudflare EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY = pk_live.
- **Driver ID checks (recommended)** — Smile ID (ID + selfie, both countries) + Checkr (US background/driving
  record). Client opens accounts in the company name; 1–2 days each to connect. In both client checklists.
- **Before launch** — EXPO_PUBLIC_PHONE_LOGIN=off until SMS is paid; remove test numbers; real prices; lawyer review
  of /privacy and /terms; move domain + app to the client's Cloudflare account (possible from 2026-12-02).

## Admin "My documents" — live 2026-12-08
Joseph asked to keep his own driving licence and bank card (front and back) in the app.
Admin menu → **My documents**. Files go to the PRIVATE `admin-documents` bucket
(migration `20261208000003_admin_documents.sql`). Each admin can only see, add, replace or delete
files in their OWN folder — drivers, riders and other admins cannot open them
(tested in `supabase/tests/admin_documents.test.sql`). Photos stay hidden until "View" is tapped,
and the page shows a "never share these" warning. Drivers do NOT upload a bank card; they type bank details.

## Only the owner can be admin — live 2026-12-08
Joseph's documents were moved from the test admin account to his email account (nderitondungu@gmail.com),
which is now the ONLY admin. `20261208000005_admin_allowlist.sql`: a profile can only have role `admin`
if its id is in `public.admin_allowlist` (no app access to that table; only the Supabase SQL editor can add
to it). Test Admin (+254700000099) is now a passenger. Tested in `supabase/tests/admin_allowlist.test.sql`.
USA: optional "Proof of address (last 3 months)" document (`20261208000006_us_proof_of_address.sql`, live 2026-12-08).
Not needed to submit; the admin driver page shows what to check (date, name, address matches license).

## Phone login live (Twilio Verify) — 2026-12-10
Joseph's Twilio account (business profile "LIFT ME" under JN CARRIERS) approved; Verify service "Lift Me"
(SMS + RCS, 6 digits, Fraud Guard Standard, Geo: Kenya + United States). Supabase → Auth → Phone → Twilio Verify.
EXPO_PUBLIC_PHONE_LOGIN is not set in Cloudflare, so "Use my phone number instead" shows. Tested with a real
Kenyan number. Admin → My documents now has "Log in with your phone too" (adds a login phone to the email
account via a phone_change SMS code).

## Kenya for now: Equity Paybill + M-Pesa code — built 2026-12-11
- Until Joseph's own Safaricom Paybill is live, Kenya riders pay the driver **cash or M-Pesa to the driver's phone**.
  The in-app (sandbox) M-Pesa option is off for Nairobi (`payment_methods = {cash}`); in-app M-Pesa tips are off with it.
- Drivers pay commission to **Equity Paybill 247247**, account = Joseph's Equity account number. Then, in Earnings,
  they type the M-Pesa code + amount ("I've paid"). Joseph gets a push, checks his statement and taps **Confirm**
  (balance clears, amount can be corrected) or **Reject** with a reason (driver is told) in Admin → Paybill payments.
- The account number is in the admin-only table `market_payment_accounts`, set in Admin → Pricing → Kenya →
  "Bank account for the Paybill (private)". Save it **before** typing 247247 as the Paybill: with the account empty,
  drivers would be told to use their own phone as the account number (automatic mode, for Lift Me's own Paybill later).
- Later: empty the account box and put Lift Me's own Paybill in → back to automatic matching (account = driver's phone).
