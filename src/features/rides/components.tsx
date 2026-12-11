import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Input, Notice, Pill, Row, Stars, toneForStatus } from '@/components';
import { formatDistance, formatDuration, formatMoney, RIDE_STATUS_LABEL } from '@/lib/format';
import { methodLabel, paymentLabel } from '@/features/payments/cards';
import { callFunction, supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';
import { useSignedPhoto } from './hooks';
import type { RideDetails } from './types';
import { useRideTypeName } from './rideTypes';
import { receiptHtml, receiptNumber, receiptText, type ReceiptData, type ReceiptLine } from './receiptShare';
import { useRideTip } from './Tip';
import { MessageButton } from '@/features/chat/MessageButton';
import { CallButton } from '@/features/calls/CallButton';
import { CHAT_OPEN } from '@/features/chat/useChat';

export function DriverCard({ details }: { details: RideDetails }) {
  const d = details.driver;
  const photo = useSignedPhoto(d?.photo_path);
  if (!d) return null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {photo.data ? (
          <Image source={{ uri: photo.data }} style={styles.avatar} accessibilityLabel={`Photo of ${d.full_name}`} />
        ) : (
          <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={26} color={colors.secondary} /></View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={type.h3}>{d.full_name}</Text>
          <Text style={type.small}>{d.rating ? `★ ${d.rating}` : 'New driver'}</Text>
        </View>
      </View>
      {CHAT_OPEN.includes(details.ride.status) ? (
        <View style={styles.contactRow}>
          <CallButton rideId={details.ride.id} role="passenger" />
          <MessageButton rideId={details.ride.id} role="passenger" />
          {d.phone ? <Button title="Phone" small variant="outline" onPress={() => Linking.openURL(`tel:${d.phone}`)} /> : null}
        </View>
      ) : d.phone ? (
        <Button title="Phone" small variant="outline" onPress={() => Linking.openURL(`tel:${d.phone}`)} style={{ alignSelf: 'flex-start', marginTop: space.sm }} />
      ) : null}
      {d.vehicle ? (
        <View style={styles.plateRow}>
          <Text style={type.body}>{d.vehicle.colour} {d.vehicle.make} {d.vehicle.model}</Text>
          <View style={styles.plate}><Text style={styles.plateText}>{d.vehicle.plate}</Text></View>
        </View>
      ) : null}
    </Card>
  );
}

export function Receipt({ details }: { details: RideDetails }) {
  const r = details.ride;
  const rideTypeName = useRideTypeName(r.ride_type);
  const tip = useRideTip(r.id);
  const receipt = buildReceipt(details, rideTypeName, tip.data?.status === 'paid' ? tip.data.amount : null);
  const shareable = r.status === 'completed' || (r.status === 'cancelled' && r.cancellation_fee > 0);
  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.sm }}>
        <Text style={type.h3}>Receipt</Text>
        <Pill text={RIDE_STATUS_LABEL[r.status] ?? r.status} tone={toneForStatus(r.status)} />
      </View>
      <Row label="Date" value={receipt.date} />
      {receipt.lines.map((l) => (
        <View key={l.label}>
          {l.gapBefore ? <View style={styles.divider} /> : null}
          <Row label={l.label} value={l.value} bold={l.bold} />
        </View>
      ))}
      {shareable ? (
        <View style={styles.contactRow}>
          <Button title="Share receipt" small variant="outline" onPress={() => shareReceipt(receipt)} style={{ flex: 1 }} />
          {Platform.OS === 'web' ? (
            <Button title="Save as PDF" small variant="outline" onPress={() => printReceipt(receipt)} style={{ flex: 1 }}
              accessibilityHint="Opens the print window, where you can choose Save as PDF" />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/** The receipt's lines, the same on screen, in the shared text and in the PDF. */
export function buildReceipt(details: RideDetails, rideTypeName: string, paidTip: number | null): ReceiptData {
  const r = details.ride;
  const p = details.payment;
  const money = (n: number) => formatMoney(n, r.currency, details.market?.currency_decimals);
  const lines: ReceiptLine[] = [
    { label: 'From', value: r.pickup_address },
    { label: 'To', value: r.dropoff_address },
    { label: 'Distance', value: `${formatDistance(r.distance_m, details.market?.distance_unit)} · ${formatDuration(r.duration_s)}` },
    { label: 'Ride type', value: rideTypeName },
  ];
  if (details.passenger) lines.push({ label: 'Rider', value: details.passenger.full_name });
  if (details.driver) {
    const v = details.driver.vehicle;
    lines.push({ label: 'Driver', value: v ? `${details.driver.full_name} · ${v.plate}` : details.driver.full_name });
  }
  const moneyLines: ReceiptLine[] = [];
  if (Number(r.surge_multiplier ?? 1) > 1 && r.status !== 'cancelled') {
    moneyLines.push({ label: 'Busy-time price', value: `×${Number(r.surge_multiplier).toFixed(1)} (included)` });
  }
  if (r.promo_code && r.promo_discount > 0 && r.status !== 'cancelled') {
    moneyLines.push({ label: `Promo ${r.promo_code}`, value: `− ${money(r.promo_discount)}` });
  }
  if (r.status === 'cancelled' && r.cancellation_fee > 0) {
    moneyLines.push({ label: 'Cancellation fee', value: money(r.cancellation_fee), bold: true });
  } else {
    moneyLines.push({ label: 'Total', value: money(r.fare), bold: true });
  }
  if (paidTip) moneyLines.push({ label: 'Tip (all to the driver)', value: money(paidTip) });
  moneyLines.push({ label: 'Payment', value: p ? `${paymentLabel(p)} · ${p.status}` : methodLabel(r.payment_method) });
  if (p?.method === 'mpesa' && p.mpesa_receipt) moneyLines.push({ label: 'M-Pesa receipt', value: p.mpesa_receipt });
  moneyLines.forEach((l, i) => lines.push(i === 0 ? { ...l, gapBefore: true } : l));
  // With the year: receipts get kept for expense claims.
  const date = new Date(r.completed_at ?? r.requested_at).toLocaleString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return { number: receiptNumber(r.id), date, lines };
}

async function shareReceipt(receipt: ReceiptData) {
  const message = receiptText(receipt);
  if (Platform.OS !== 'web') {
    await Share.share({ message });
    return;
  }
  // Phone browsers: the normal Share sheet (WhatsApp, SMS, email…). Otherwise copy it.
  if (navigator.share) {
    await navigator.share({ title: `Lift Me receipt ${receipt.number}`, text: message }).catch(() => undefined);
    return;
  }
  await navigator.clipboard?.writeText(message);
  window.alert('Receipt copied. You can paste it into a message or email.');
}

/** Web: prints a clean one-page receipt; the print window offers "Save as PDF". The person stays in the app. */
function printReceipt(receipt: ReceiptData) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(receiptHtml(receipt));
  doc.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  }, 300);
}

/** Plain-English reason for a failed M-Pesa payment (Daraja result codes). */
export function mpesaFailureReason(code: string | null | undefined, desc: string | null | undefined): string {
  switch (code) {
    case '1': return 'There isn\'t enough money in your M-Pesa account.';
    case '1032': return 'The M-Pesa prompt was cancelled.';
    case '1037': return 'Your phone couldn\'t be reached. Make sure it\'s on, unlocked and has signal, then try again.';
    case '2001': return 'The M-Pesa PIN was wrong.';
    case '1025':
    case '9999': return 'M-Pesa had a problem sending the prompt. Please try again.';
    default: return desc ? `M-Pesa said: ${desc}` : 'Please try again.';
  }
}

/** Passenger: pay with M-Pesa (STK push) or switch to cash. Success only ever comes from the server. */
export function PassengerPayment({ details }: { details: RideDetails }) {
  const qc = useQueryClient();
  const p = details.payment;
  const [phone, setPhone] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['ride', details.ride.id] });

  const push = useMutation({
    mutationFn: () => callFunction<{ message: string }>('mpesa-stk-push', { ride_id: details.ride.id, phone: phone || undefined }),
    onSettled: refresh,
  });
  const toCash = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('change_payment_method', { p_ride_id: details.ride.id, p_method: 'cash' });
      if (error) throw error;
    },
    onSettled: refresh,
  });

  if (!p) return null;
  // A cancellation fee is never paid in cash (the driver isn't there to collect it).
  const cashAllowed = details.ride.status !== 'cancelled' && (details.market?.payment_methods?.includes('cash') ?? true);
  if (p.status === 'paid') return <Notice tone="success" text={`Paid ${formatMoney(p.amount, p.currency)} · ${paymentLabel(p)}. Thank you!`} />;
  if (p.method === 'cash') {
    const mpesaToDriver = p.currency === 'KES' && !details.market?.payment_methods?.includes('mpesa');
    return <Notice text={`Please pay your driver ${formatMoney(p.amount, p.currency)} ${mpesaToDriver ? 'in cash or by M-Pesa to their phone' : 'in cash'}.`} />;
  }
  if (p.method === 'card') return <CardPayment details={details} cashAllowed={cashAllowed} onCash={() => toCash.mutate()} cashPending={toCash.isPending} cashError={toCash.error} />;

  return (
    <Card>
      <Text style={type.h3}>Pay {formatMoney(p.amount, p.currency)} with M-Pesa</Text>
      {p.status === 'failed' ? <Notice tone="error" text={`Payment did not go through. ${mpesaFailureReason(p.result_code, p.result_desc)}`} /> : null}
      {push.isSuccess && p.status === 'pending' ? (
        <Notice text="Check your phone and enter your M-Pesa PIN. This screen updates when M-Pesa confirms." />
      ) : null}
      <Input
        label="M-Pesa number (leave empty to use your account number)"
        placeholder="07XX XXX XXX"
        keyboardType="phone-pad"
        value={phone}
        onChangeText={setPhone}
      />
      <ErrorMessage error={push.error ?? toCash.error} />
      <Button title={push.isSuccess ? 'Send the prompt again' : 'Pay with M-Pesa'} onPress={() => push.mutate()} loading={push.isPending} />
      {cashAllowed ? (
        <Button title="I'll pay cash instead" variant="ghost" onPress={() => toCash.mutate()} loading={toCash.isPending} style={{ marginTop: space.sm }} />
      ) : null}
    </Card>
  );
}

/** Card trips: the saved card is charged automatically when the trip ends. If it fails: try again, change card, or pay cash. */
function CardPayment({ details, cashAllowed, onCash, cashPending, cashError }: {
  details: RideDetails; cashAllowed: boolean; onCash: () => void; cashPending: boolean; cashError: unknown;
}) {
  const qc = useQueryClient();
  const p = details.payment!;
  const retry = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('change_payment_method', { p_ride_id: details.ride.id, p_method: 'card' });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['ride', details.ride.id] }),
  });
  if (p.status === 'pending') {
    return <Notice text={`Charging ${formatMoney(p.amount, p.currency)} to your card… This updates in a moment.`} />;
  }
  return (
    <Card>
      <Text style={type.h3}>Card payment of {formatMoney(p.amount, p.currency)} did not go through</Text>
      <Notice tone="error" text={p.result_desc || 'Your card was declined.'} />
      <ErrorMessage error={retry.error ?? cashError} />
      <Button title="Try again" onPress={() => retry.mutate()} loading={retry.isPending} />
      <Button title="Use a different card" variant="outline" onPress={() => router.push('/passenger/payment')} style={{ marginTop: space.sm }} />
      {cashAllowed ? (
        <Button title="I'll pay cash instead" variant="ghost" onPress={onCash} loading={cashPending} style={{ marginTop: space.sm }} />
      ) : null}
    </Card>
  );
}

export function RatePanel({ details, who }: { details: RideDetails; who: 'driver' | 'passenger' }) {
  const qc = useQueryClient();
  const [stars, setStars] = useState(details.my_rating?.stars ?? 0);
  const [comment, setComment] = useState(details.my_rating?.comment ?? '');
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('rate_ride', { p_ride_id: details.ride.id, p_stars: stars, p_comment: comment || undefined });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ride', details.ride.id] }),
  });
  if (details.ride.status !== 'completed') return null;
  return (
    <Card>
      <Text style={[type.h3, { marginBottom: space.md }]}>{details.my_rating ? 'Your rating' : `Rate your ${who}`}</Text>
      <Stars value={stars} onChange={setStars} />
      <View style={{ height: space.md }} />
      <Input placeholder="Add a comment (optional)" value={comment} onChangeText={setComment} maxLength={500} multiline />
      <ErrorMessage error={save.error} />
      {save.isSuccess ? <Notice tone="success" text="Thanks for your rating!" /> : null}
      <Button title={details.my_rating ? 'Update rating' : 'Submit rating'} variant="dark" disabled={!stars} loading={save.isPending} onPress={() => save.mutate()} />
    </Card>
  );
}

const styles = StyleSheet.create({
  contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarEmpty: { backgroundColor: colors.ivory, alignItems: 'center', justifyContent: 'center' },
  plateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md },
  plate: { backgroundColor: colors.brand, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  plateText: { fontFamily: fonts.bold, fontSize: 15, color: colors.onBrand, letterSpacing: 1 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: space.sm },
});
