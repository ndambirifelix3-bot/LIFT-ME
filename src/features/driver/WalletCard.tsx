import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, ErrorMessage, Input, Notice, Pill } from '@/components';
import { supabase } from '@/lib/supabase';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { colors, fonts, space, type } from '@/theme';
import { MpesaPayCard } from './MpesaPayCard';
import { ledgerLabel, type LedgerEntry, type PaybillClaim, type Wallet } from './wallet';

/** Balance at the top of Earnings: who owes whom, the limit, and how to pay. */
export function WalletCard({ wallet }: { wallet: Wallet }) {
  const money = (n: number) => formatMoney(n, wallet.currency, wallet.currency_decimals);
  const owes = wallet.balance < 0;
  const owed = wallet.balance > 0;
  return (
    <Card style={owes && wallet.over_limit ? { borderColor: colors.error, borderWidth: 2 } : undefined}>
      <Text style={type.label}>{owed ? 'Lift Me owes you' : 'You owe Lift Me'}</Text>
      <Text style={[styles.amount, owes && { color: colors.error }, owed && { color: colors.success }]}>
        {money(Math.abs(wallet.balance))}
      </Text>
      <Text style={type.small}>
        {owes
          ? 'Commission on cash trips (you kept the full fare).'
          : owed
            ? 'Your share of trips paid by M-Pesa. Lift Me sends it to you as a payout.'
            : wallet.launch_offer?.active
              ? 'Nothing to pay. You are on the welcome offer, so no commission is added. After it ends, the commission on each cash trip is added here.'
              : 'Nothing to pay. After each cash trip, Lift Me\'s commission is added here and you pay it by M-Pesa.'}
      </Text>
      {owes && wallet.debt_limit != null ? (
        <View style={{ marginTop: space.md }}>
          {wallet.over_limit ? (
            <Notice tone="error" text={`You can't go online until you pay. You may owe up to ${money(wallet.debt_limit)}.`} />
          ) : (
            <Text style={type.small}>You can keep driving while you owe up to {money(wallet.debt_limit)}.</Text>
          )}
        </View>
      ) : null}
      {owes && wallet.paybill ? <PaybillCard paybill={wallet.paybill} amount={money(-wallet.balance)} owed={-wallet.balance} /> : null}
      {wallet.paybill_claims?.length ? <ClaimsList claims={wallet.paybill_claims} money={money} /> : null}
      {owes && wallet.can_pay_mpesa ? <MpesaPayCard wallet={wallet} /> : null}
      {owes && wallet.payment_instructions ? (
        <View style={styles.howTo}>
          <Text style={[type.label, { marginBottom: 4 }]}>{wallet.can_pay_mpesa ? 'Or pay another way' : 'How to pay'}</Text>
          <Text style={type.body}>{wallet.payment_instructions}</Text>
        </View>
      ) : null}
    </Card>
  );
}

/**
 * How to pay through the Paybill. Automatic mode: the account number is the driver's phone, so the payment is
 * matched by itself. Manual mode (one fixed bank account): after paying, the driver types the M-Pesa code and an
 * admin confirms it against the bank statement.
 */
export function PaybillCard({ paybill, amount, owed }: { paybill: { number: string; account: string; manual?: boolean }; amount: string; owed: number }) {
  return (
    <View style={styles.paybill}>
      <Text style={[type.label, { marginBottom: space.sm }]}>Pay with M-Pesa Paybill</Text>
      <CopyLine label="Business number" value={paybill.number} />
      <CopyLine label={paybill.manual ? 'Account number' : 'Account number (your phone)'} value={paybill.account} />
      <CopyLine label="Amount" value={amount} copy={false} />
      {paybill.manual ? (
        <>
          <Text style={[type.small, { marginTop: space.sm }]}>
            M-Pesa → Lipa na M-Pesa → Pay Bill. Use exactly this business number and account number. When M-Pesa sends you the confirmation message, type its code below.
          </Text>
          <ClaimForm owed={owed} />
        </>
      ) : (
        <Text style={[type.small, { marginTop: space.sm }]}>
          M-Pesa → Lipa na M-Pesa → Pay Bill. Use exactly this account number and your balance clears by itself within a minute. You will get a notification.
        </Text>
      )}
    </View>
  );
}

/** "I've paid": the M-Pesa code (10 letters and numbers, e.g. SLK4ABC123) and the amount sent. */
function ClaimForm({ owed }: { owed: number }) {
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState(String(owed));
  const [sent, setSent] = useState(false);
  const claim = useMutation({
    mutationFn: async () => {
      const c = code.replace(/\s/g, '').toUpperCase();
      if (!/^[A-Z0-9]{10}$/.test(c)) throw new Error('Type the M-Pesa code from your confirmation message: 10 letters and numbers, e.g. SLK4ABC123.');
      if (!/^\d{1,6}$/.test(amount.trim()) || +amount < 1) throw new Error('Type the amount you sent, in whole shillings.');
      const { error } = await supabase.rpc('driver_claim_paybill_payment', { p_trans_id: c, p_amount: +amount.trim() });
      if (error) throw error;
    },
    onSuccess: () => {
      setCode('');
      setSent(true);
      qc.invalidateQueries({ queryKey: ['wallet'] });
    },
  });
  return (
    <View style={{ marginTop: space.md }}>
      {sent ? <Notice tone="success" text="Thanks! Lift Me will check it and clear your balance. You will get a notification." /> : null}
      <Input label="M-Pesa code" value={code} onChangeText={(t) => { setCode(t); setSent(false); }} autoCapitalize="characters" placeholder="SLK4ABC123" maxLength={12} />
      <Input label="Amount sent (KES)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
      <Button title="I've paid" variant="dark" onPress={() => claim.mutate()} loading={claim.isPending} />
      <ErrorMessage error={claim.error} />
    </View>
  );
}

const CLAIM_PILL: Record<PaybillClaim['status'], { text: string; tone: 'good' | 'bad' | 'neutral' }> = {
  claimed: { text: 'Being checked', tone: 'neutral' },
  matched: { text: 'Confirmed', tone: 'good' },
  rejected: { text: 'Not confirmed', tone: 'bad' },
  unmatched: { text: 'Being checked', tone: 'neutral' },
};

/** The driver's recent "I've paid" codes and what happened to each. */
function ClaimsList({ claims, money }: { claims: PaybillClaim[]; money: (n: number) => string }) {
  return (
    <View style={{ marginTop: space.md }}>
      <Text style={[type.label, { marginBottom: 4 }]}>Your Paybill payments</Text>
      {claims.map((c) => (
        <View key={c.trans_id} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={type.body}>{money(c.amount)} · {c.trans_id}</Text>
            <Text style={type.small}>
              {formatDateTime(c.created_at)}
              {c.status === 'rejected' && c.review_note ? ` · ${c.review_note}` : ''}
            </Text>
          </View>
          <Pill text={CLAIM_PILL[c.status].text} tone={CLAIM_PILL[c.status].tone} />
        </View>
      ))}
    </View>
  );
}

function CopyLine({ label, value, copy = true }: { label: string; value: string; copy?: boolean }) {
  const [done, setDone] = useState(false);
  const canCopy = copy && Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.clipboard;
  return (
    <View style={styles.copyRow}>
      <View style={{ flex: 1 }}>
        <Text style={type.small}>{label}</Text>
        <Text style={styles.copyValue} selectable>{value}</Text>
      </View>
      {canCopy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Copy ${label}`}
          onPress={() => navigator.clipboard.writeText(value.replace(/\s/g, '')).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {})}
          style={styles.copyBtn}
        >
          <Text style={styles.copyBtnText}>{done ? 'Copied' : 'Copy'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** "Launch offer: no commission until … / for N more trips." */
export function LaunchOfferNotice({ wallet }: { wallet: Wallet }) {
  const o = wallet.launch_offer;
  if (!o?.active) return null;
  const parts = [
    o.ends_at ? `until ${formatDate(o.ends_at)}` : '',
    o.trips_left != null ? `for your next ${o.trips_left} ${o.trips_left === 1 ? 'trip' : 'trips'}` : '',
  ].filter(Boolean);
  return (
    <Notice
      tone="success"
      text={`Welcome offer: Lift Me takes no commission ${parts.join(' or ')}${parts.length > 1 ? ', whichever comes first' : ''}. You keep the whole fare.`}
    />
  );
}

/** Short warning on the driver Home screen when they owe too much to go online. */
export function BalanceDueCard({ wallet }: { wallet: Wallet }) {
  if (!wallet.over_limit) return null;
  return (
    <Card style={{ borderColor: colors.error, borderWidth: 2 }}>
      <Text style={type.h3}>Please pay your balance</Text>
      <Text style={[type.body, { marginVertical: space.sm }]}>
        You owe Lift Me {formatMoney(-wallet.balance, wallet.currency, wallet.currency_decimals)} in commission. Pay it to go online again.
      </Text>
      <Button title={wallet.can_pay_mpesa ? 'Pay now' : 'How to pay'} variant="dark" small onPress={() => router.push('/driver/earnings')} />
    </Card>
  );
}

/** One line of money history. */
export function LedgerRow({ entry, decimals, admin = false }: { entry: LedgerEntry; decimals: number; admin?: boolean }) {
  const plus = entry.amount > 0;
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={type.body}>{ledgerLabel(entry.kind, admin)}</Text>
        <Text style={type.small}>
          {formatDateTime(entry.created_at)}
          {entry.reference ? ` · Ref ${entry.reference}` : ''}
          {entry.kind === 'adjustment' && entry.note ? ` · ${entry.note}` : ''}
        </Text>
      </View>
      <Text style={[styles.delta, { color: plus ? colors.success : colors.error }]}>
        {plus ? '+' : '−'}{formatMoney(Math.abs(entry.amount), entry.currency, decimals)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { fontFamily: fonts.bold, fontSize: 30, color: colors.text, marginVertical: 4 },
  paybill: { marginTop: space.md, padding: space.md, borderRadius: 12, backgroundColor: '#E3F6EC' },
  copyRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 },
  copyValue: { fontFamily: fonts.bold, fontSize: 20, color: colors.text, letterSpacing: 1 },
  copyBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.black },
  copyBtnText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.brandOnDark },
  howTo: { marginTop: space.md, padding: space.md, borderRadius: 12, backgroundColor: colors.ivory },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  delta: { fontFamily: fonts.semibold, fontSize: 15 },
});
