import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Text } from 'react-native';
import { Button, Card, ErrorMessage, Header, Loading, Notice, Row, Screen } from '@/components';
import { DeliveryProof } from '@/features/delivery/DeliveryProof';
import { RatePanel, Receipt } from '@/features/rides/components';
import { useRideAction, useRideDetails, useRideRealtime } from '@/features/rides/hooks';
import { paymentLabel } from '@/features/payments/cards';
import { useWallet } from '@/features/driver/wallet';
import { DriverLostItem } from '@/features/rides/LostItem';
import { DriverTipNote } from '@/features/rides/Tip';
import { formatMoney } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

/** After a cash trip: the commission now added to what the driver owes Lift Me, and the new total. */
function CashCommissionNote({ rideId, waived }: { rideId: string; waived: boolean }) {
  const { data: w, refetch } = useWallet();
  const missing = !!w && !waived && !w.entries.some((e) => e.ride_id === rideId && e.kind === 'cash_commission');
  // Just confirmed the cash: fetch the wallet again so the new commission shows.
  useEffect(() => { if (missing) void refetch(); }, [missing, refetch]);
  if (!w) return null;
  const money = (n: number) => formatMoney(n, w.currency, w.currency_decimals);
  const entry = w.entries.find((e) => e.ride_id === rideId && e.kind === 'cash_commission');
  if (!entry) {
    return waived ? <Notice tone="success" text="Welcome offer: no commission on this cash trip. You keep the whole fare." /> : null;
  }
  const after = entry.balance_after;
  return (
    <Card>
      <Text style={type.h3}>Cash trip: commission owed</Text>
      <Row label="Added to what you owe Lift Me" value={money(-entry.amount)} />
      <Row
        label={after < 0 ? 'You owe Lift Me now' : 'Your balance now'}
        value={money(Math.abs(w.balance))}
        bold
      />
      <Text style={[type.small, { marginVertical: space.sm }]}>
        {w.debt_limit != null && w.balance < 0
          ? w.over_limit
            ? `You owe more than ${money(w.debt_limit)}. Pay to go online again.`
            : `You can keep driving while you owe up to ${money(w.debt_limit)}.`
          : 'You kept the full fare in cash, so the commission is added to your balance.'}
        {w.paybill ? ` Pay by M-Pesa Paybill ${w.paybill.number}, account ${w.paybill.account}.` : ''}
      </Text>
      <Button title="See balance and pay" variant="dark" small onPress={() => router.push('/driver/earnings')} />
    </Card>
  );
}

/** Trip summary for the driver: collect cash, see M-Pesa status, rate the passenger. */
export default function DriverRideDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const details = useRideDetails(id);
  useRideRealtime(id, null);
  const wallet = useWallet();
  const cash = useRideAction(() => supabase.rpc('confirm_cash_payment', { p_ride_id: id! }));

  if (details.isLoading) return <Loading />;
  const d = details.data;
  const r = d?.ride;
  const p = d?.payment;

  return (
    <Screen onRefresh={() => details.refetch()} refreshing={details.isRefetching}>
      <Header title="Trip summary" back />
      <ErrorMessage error={details.error} onRetry={() => details.refetch()} />
      {d && r ? (
        <>
          {r.status === 'completed' ? (
            <Card>
              <Text style={type.h3}>Your earnings</Text>
              <Row label="Fare" value={formatMoney(r.fare, r.currency)} />
              <Row
                label={r.commission_waived ? 'Lift Me commission (welcome offer)' : `Lift Me commission (${r.commission_percent ?? 0}%)`}
                value={r.commission_waived ? 'None' : `− ${formatMoney(r.platform_commission, r.currency)}`}
              />
              <Row label="You earn" value={formatMoney(r.driver_earnings, r.currency)} bold />
            </Card>
          ) : null}
          {r.status === 'cancelled' && r.cancellation_fee > 0 ? (
            <Card>
              <Text style={type.h3}>Cancellation fee</Text>
              <Row label="Passenger pays" value={formatMoney(r.cancellation_fee, r.currency)} />
              <Row label={`Lift Me commission (${r.commission_percent ?? 0}%)`} value={`− ${formatMoney(r.platform_commission, r.currency)}`} />
              <Row label="You earn" value={formatMoney(r.driver_earnings, r.currency)} bold />
              <Notice
                tone={p?.status === 'paid' ? 'success' : 'brand'}
                text={p?.status === 'paid' ? 'Paid. Your share is in Driver money.' : 'Added to your Driver money as soon as the passenger pays.'}
              />
            </Card>
          ) : null}
          {r.status !== 'cancelled' && p && p.method === 'card' && p.status === 'pending' ? (
            <Notice text="The passenger's card is being charged automatically. No cash needed." />
          ) : null}
          {r.status !== 'cancelled' && p && p.status !== 'paid' && !(p.method === 'card' && p.status === 'pending') ? (
            <Card>
              {p.method === 'card' ? (
                <Notice tone="error" text="The passenger's card payment failed. They can try again in their app. If they pay you cash instead, tap below." />
              ) : p.method === 'cash' ? (
                <Text style={[type.h3, { marginBottom: space.md }]}>Collect {formatMoney(p.amount, p.currency)} cash</Text>
              ) : (
                <Notice text={`Waiting for the passenger's M-Pesa payment (${p.status}). If they pay you cash instead, tap below.`} />
              )}
              <ErrorMessage error={cash.error} />
              <Button title="Cash received" onPress={() => cash.mutate(undefined)} loading={cash.isPending} />
            </Card>
          ) : null}
          {r.status !== 'cancelled' && p?.status === 'paid' ? <Notice tone="success" text={`Paid · ${paymentLabel(p)}`} /> : null}
          {r.status === 'completed' && p?.method === 'cash' && p.status === 'paid' && wallet.data ? (
            <CashCommissionNote rideId={r.id} waived={!!r.commission_waived} />
          ) : null}
          {r.status === 'completed' ? <DriverTipNote rideId={r.id} /> : null}
          {r.status === 'completed' ? <DriverLostItem rideId={r.id} /> : null}
          <Receipt details={d} />
          <DeliveryProof ride={r} />
          <RatePanel details={d} who="passenger" />
          <Button title="Back to home" variant="dark" onPress={() => router.replace('/driver')} />
        </>
      ) : null}
    </Screen>
  );
}
