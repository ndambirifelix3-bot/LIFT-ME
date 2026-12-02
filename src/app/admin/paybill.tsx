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
  created_at: string;
};

/**
 * Money drivers paid into Lift Me's M-Pesa Paybill. Payments whose account number was a driver's phone
 * are matched automatically; the rest wait here for the admin to put on the right driver.
 */
export default function AdminPaybill() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-paybill'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('paybill_payments')
        .select('id, trans_id, amount, currency, account_ref, msisdn, payer_name, driver_id, status, created_at')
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

  return (
    <AdminPage
      title="Paybill payments"
      subtitle="Drivers pay what they owe to the Lift Me Paybill with their phone number as the account. Matching payments clear their balance automatically."
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
    >
      {q.isLoading ? <Loading /> : null}
      <ErrorMessage error={q.error} onRetry={() => q.refetch()} />
      {unmatched.length ? (
        <>
          <Notice tone="error" text={`${unmatched.length} payment${unmatched.length === 1 ? '' : 's'} with an account number that is not a driver's phone. Put each on the right driver.`} />
          {unmatched.map((p) => <AssignCard key={p.id} payment={p} onDone={() => qc.invalidateQueries({ queryKey: ['admin-paybill'] })} />)}
        </>
      ) : null}
      {q.data && rows.length === 0 ? <Text style={type.small}>No Paybill payments yet.</Text> : null}
      {rows.length ? (
        <Table
          headers={['When', 'M-Pesa code', 'Amount', 'Account typed', 'Paid by', 'Driver']}
          rows={rows.map((r) => [
            formatDateTime(r.created_at),
            r.trans_id,
            formatMoney(r.amount, r.currency),
            r.account_ref || '—',
            [r.payer_name, r.msisdn].filter(Boolean).join(' · ') || '—',
            r.driver_id ? (q.data?.names[r.driver_id] ?? 'Driver') : <Pill key="u" text="Not matched" tone="bad" />,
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
