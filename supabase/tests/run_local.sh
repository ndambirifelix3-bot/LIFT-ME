#!/usr/bin/env bash
# Runs the database tests on a throwaway local Postgres + PostGIS.
# Usage: npm run test:db   (needs Postgres 16 + PostGIS installed locally)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$(mktemp -d)"
PORT="${PGPORT_TEST:-54329}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then chown -R postgres "$DATA"; RUNAS="sudo -u postgres"; fi
cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
$RUNAS "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k /tmp" -l "$DATA/log" start >/dev/null
PSQL=(psql -h /tmp -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f "$HERE/local_shim.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  "${PSQL[@]}" -f "$f" >/dev/null
done
# Older tests start and finish trips without codes; ride_codes.test.sql switches the codes back on.
"${PSQL[@]}" -c "update public.markets set ride_pin_required = false, delivery_code_required = false" >/dev/null
"${PSQL[@]}" -f "$HERE/rls_and_rides.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/security.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/markets.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/push.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/vehicle_types.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/driver_wallet.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/auto_offline.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/nationwide.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/email_login.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/admin_notify.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/card_payments.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/commission.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/mpesa_recheck.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/driver_mpesa.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/fees_and_promos.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/business_stats.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/document_expiry.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/referrals.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/scheduled_rides.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/ride_chat.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/lost_items.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/busy_pricing.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/tips.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/broadcasts.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/statements.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/fraud.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/export.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/demand.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/ride_calls.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/services.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/ride_codes.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/paybill.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/paybill_claims.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/admin_documents.test.sql" >/dev/null
"${PSQL[@]}" -f "$HERE/admin_allowlist.test.sql" >/dev/null
bash "$HERE/concurrent_accept.test.sh" "$PORT"
echo "ALL DATABASE TESTS PASSED"
