import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Input, Loading, Notice, Pill } from '@/components';
import { AdminPage, Table } from '@/features/admin/AdminPage';
import { formatDateTime, formatMoney } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

type Payment = {
  id: string;
  trans_id: string;
  amount: number;
  currency: string;
  account_ref: string;
  msisdn: string | null;
  payer_name: string | null;
  driver_id: string | null;
  status: string;
  review_note: string | null;
  created_at: string;
};

const STATUS_PILL: Record<string, { text: string; tone: 'good' | 'bad' | 'neutral' }> = {
  matched: { text: 'Paid', tone: 'good' },
  unmatched: { text: 'Not matched', tone: 'bad' },
  claimed: { text: 'Check bank', tone: 'neutral' },
  rejected: { text: 'Rejected', tone: 'bad' },
};

/**
 * Money drivers paid into Lift Me's M-Pesa Paybill. Payments whose account number was a driver's phone
 * are matched automatically; the rest wait here for the admin to put on the right driver.
 * With a fixed bank account (e.g. Equity 247247), drivers type their M-Pesa code after paying; the admin checks
 * the bank statement and confirms or rejects each one here.
 */
export default function AdminPaybill() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-paybill'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('paybill_payments')
        .select('id, trans_id, amount, currency, account_ref, msisdn, payer_name, driver_id, status, review_note, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const rows = data as Payment[];
      const ids = [...new Set(rows.map((r) => r.driver_id).filter(Boolean))] as string[];
      const names: Record<string, string> = {};
      if (ids.length) {
        const p = await supabase.from('profiles').select('id, full_name, phone').in('id', ids);
        for (const x of p.data ?? []) names[x.id] = [x.full_name, x.phone].filter(Boolean).join(' · ');
      }
      return { rows, names };
    },
  });
  const rows = q.data?.rows ?? [];
  const unmatched = rows.filter((r) => r.status === 'unmatched');
  const claims = rows.filter((r) => r.status === 'claimed');
  const done = () => qc.invalidateQueries({ queryKey: ['admin-paybill'] });

  return (
    <AdminPage
      title="Paybill payments"
      subtitle="Drivers pay what they owe by M-Pesa Paybill. Codes drivers type after paying wait here until you check your bank statement and confirm them."
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
    >
      {q.isLoading ? <Loading /> : null}
      <ErrorMessage error={q.error} onRetry={() => q.refetch()} />
      {claims.length ? (
        <>
          <Notice text={`${claims.length} payment${claims.length === 1 ? '' : 's'} to check. Open your bank statement and look for each M-Pesa code and amount, then confirm or reject.`} />
          {claims.map((p) => <ClaimCard key={p.id} payment={p} driver={p.driver_id ? q.data?.names[p.driver_id] : undefined} onDone={done} />)}
        </>
      ) : null}
      {unmatched.length ? (
        <>
          <Notice tone="error" text={`${unmatched.length} payment${unmatched.length === 1 ? '' : 's'} with an account number that is not a driver's phone. Put each on the right driver.`} />
          {unmatched.map((p) => <AssignCard key={p.id} payment={p} onDone={done} />)}
        </>
      ) : null}
      {q.data && rows.length === 0 ? <Text style={type.small}>No Paybill payments yet.</Text> : null}
      {rows.length ? (
        <Table
          headers={['When', 'M-Pesa code', 'Amount', 'Account typed', 'Paid by', 'Driver', 'Status']}
          rows={rows.map((r) => [
            formatDateTime(r.created_at),
            r.trans_id,
            formatMoney(r.amount, r.currency),
            r.account_ref || '—',
            [r.payer_name, r.msisdn].filter(Boolean).join(' · ') || '—',
            r.driver_id ? (q.data?.names[r.driver_id] ?? 'Driver') : '—',
            <Pill key="s" text={STATUS_PILL[r.status]?.text ?? r.status} tone={STATUS_PILL[r.status]?.tone ?? 'neutral'} />,
          ])}
        />
      ) : null}
    </AdminPage>
  );
}

function AssignCard({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const [phone, setPhone] = useState('');
  const assign = useMutation({
    mutationFn: async () => {
      if (!phone.trim()) throw new Error("Enter the driver's phone number.");
      const { error } = await supabase.rpc('admin_assign_paybill_payment', { p_id: payment.id, p_driver_phone: phone.trim() });
      if (error) throw error;
    },
    onSuccess: onDone,
  });
  return (
    <Card>
      <Text style={type.h3}>{formatMoney(payment.amount, payment.currency)} · {payment.trans_id}</Text>
      <Text style={[type.small, { marginBottom: space.sm }]}>
        {formatDateTime(payment.created_at)} · account typed “{payment.account_ref || 'nothing'}”
        {payment.payer_name || payment.msisdn ? ` · from ${[payment.payer_name, payment.msisdn].filter(Boolean).join(' ')}` : ''}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end' }}>
        <View style={{ flexGrow: 1, flexBasis: 220 }}>
          <Input label="Driver's phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
        </View>
        <Button title="Put on this driver" small onPress={() => assign.mutate()} loading={assign.isPending} />
      </View>
      <ErrorMessage error={assign.error} />
    </Card>
  );
}

/** A driver says they paid: confirm (optionally with the amount that really arrived) or reject with a reason. */
function ClaimCard({ payment, driver, onDone }: { payment: Payment; driver?: string; onDone: () => void }) {
  const [amount, setAmount] = useState(String(payment.amount));
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const confirm = useMutation({
    mutationFn: async () => {
      if (!/^\d{1,6}$/.test(amount.trim()) || +amount < 1) throw new Error('Amount: whole shillings, as shown on the bank statement.');
      const { error } = await supabase.rpc('admin_confirm_paybill_claim', { p_id: payment.id, p_amount: +amount.trim() });
      if (error) throw error;
    },
    onSuccess: onDone,
  });
  const reject = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('admin_reject_paybill_claim', { p_id: payment.id, p_reason: reason.trim() });
      if (error) throw error;
    },
    onSuccess: onDone,
  });
  return (
    <Card>
      <Text style={type.h3}>{formatMoney(payment.amount, payment.currency)} · {payment.trans_id}</Text>
      <Text style={[type.small, { marginBottom: space.sm }]}>
        {driver ?? 'Driver'} · sent {formatDateTime(payment.created_at)}
      </Text>
      {rejecting ? (
        <>
          <Input label="Why? (the driver sees this)" value={reason} onChangeText={setReason} placeholder="Not on the bank statement." maxLength={200} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
            <Button title="Reject payment" variant="dangerSolid" small onPress={() => reject.mutate()} loading={reject.isPending} />
            <Button title="Back" variant="outline" small onPress={() => setRejecting(false)} />
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'flex-end' }}>
          <View style={{ flexGrow: 1, flexBasis: 160 }}>
            <Input label="Amount that arrived (KES)" value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          </View>
          <Button title="Confirm, it's in the bank" small onPress={() => confirm.mutate()} loading={confirm.isPending} />
          <Button title="Reject" variant="outline" small onPress={() => setRejecting(true)} />
        </View>
      )}
      <ErrorMessage error={confirm.error ?? reject.error} />
    </Card>
  );
}
