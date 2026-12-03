/**
 * "Add a tip" on a finished trip (rider). All of the tip goes to the driver.
 * Card: charged at once to the saved card. M-Pesa: PIN prompt on the rider's phone, confirmed by M-Pesa.
 * Rules live in the database (supabase/migrations/20261204000001_tips.sql) and the tip-pay Edge Function.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorMessage, Input, Notice } from '@/components';
import { useSavedCard } from '@/features/payments/cards';
import { currencyDecimals, formatMoney, fromMoneyInput } from '@/lib/format';
import { callFunction, supabase } from '@/lib/supabase';
import { space, type } from '@/theme';
import type { Tables } from '@/types/database';
import type { RideDetails } from './types';

export type RideTip = Tables<'ride_tips'>;
export const TIP_DAYS = 3;

/** The latest tip on this ride (kept live, so an M-Pesa confirmation shows up by itself). */
export function useRideTip(rideId: string | undefined) {
  const qc = useQueryClient();
  const instance = useId();
  const q = useQuery({
    queryKey: ['ride-tip', rideId],
    enabled: !!rideId,
    queryFn: async () => {
      const { data, error } = await supabase.from('ride_tips').select('*').eq('ride_id', rideId!)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
    // Backup for realtime while waiting for M-Pesa.
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 5000 : false),
  });
  useEffect(() => {
    if (!rideId) return;
    const ch = supabase
      .channel(`tip-${rideId}-${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_tips', filter: `ride_id=eq.${rideId}` }, () =>
        qc.invalidateQueries({ queryKey: ['ride-tip', rideId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [rideId, instance, qc]);
  return q;
}

export function PassengerTip({ details }: { details: RideDetails }) {
  const { ride, market } = details;
  const tip = useRideTip(ride.id);
  const card = useSavedCard();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [now] = useState(() => Date.now());
  const presets = market?.tip_presets ?? [];
  const decimals = currencyDecimals(ride.currency, market?.currency_decimals);
  const money = (n: number) => formatMoney(n, ride.currency, market?.currency_decimals);
  const methods = market?.payment_methods ?? [];
  const method: 'card' | 'mpesa' | null = methods.includes('mpesa') ? 'mpesa' : methods.includes('card') && card.data ? 'card' : null;
  const amount = custom.trim() ? fromMoneyInput(custom, decimals) : picked;

  const send = useMutation({
    mutationFn: async () => {
      if (!amount || !method) throw new Error('Pick an amount.');
      const { data, error } = await supabase.rpc('create_tip', { p_ride_id: ride.id, p_amount: amount, p_method: method });
      if (error) throw error;
      return callFunction<{ status: string; message?: string }>('tip-pay', { tip_id: data.id });
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['ride-tip', ride.id] }),
  });

  const t = tip.data;
  if (tip.isLoading || !ride.driver_id) return null;
  if (t?.status === 'paid') {
    return <Notice tone="success" text={`Thank you! Your ${money(t.amount)} tip went to your driver.`} />;
  }
  if (t?.status === 'pending' && t.method === 'mpesa') {
    return (
      <Card>
        <Text style={type.h3}>Tip: {money(t.amount)}</Text>
        <Notice text="Check your phone and enter your M-Pesa PIN. This updates by itself once M-Pesa confirms." />
      </Card>
    );
  }
  const tooLate = !!ride.completed_at && now - new Date(ride.completed_at).getTime() > TIP_DAYS * 86_400_000;
  if (tooLate || !presets.length) return null;
  if (!method) {
    // US cash trip without a saved card: nothing to charge.
    return methods.includes('card') ? <Text style={type.small}>Want to tip your driver? Add a card in Wallet first.</Text> : null;
  }

  return (
    <Card>
      <Text style={type.h3}>Add a tip for your driver</Text>
      <Text style={[type.small, { marginBottom: space.sm }]}>
        All of it goes to your driver. {method === 'mpesa' ? 'Paid with M-Pesa.' : `Charged to your card •••• ${card.data?.last4 ?? ''}.`}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.sm }}>
        {presets.map((p) => (
          <Chip key={p} label={money(p)} selected={!custom && picked === p} onPress={() => { setPicked(p); setCustom(''); }} />
        ))}
      </View>
      <Input
        label="Other amount"
        value={custom}
        onChangeText={setCustom}
        keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
        placeholder={decimals ? 'e.g. 4.00' : 'e.g. 150'}
        maxLength={8}
      />
      {t?.status === 'failed' && !send.isPending && !send.error ? (
        <Notice tone="error" text={`The last tip did not go through${t.result_desc ? `: ${t.result_desc}` : '.'} You can try again.`} />
      ) : null}
      <ErrorMessage error={send.error} />
      <Button
        title={amount ? `Tip ${money(amount)}` : 'Pick an amount'}
        variant="dark"
        disabled={!amount}
        loading={send.isPending}
        onPress={() => send.mutate()}
      />
    </Card>
  );
}

/** Driver side, on the trip summary: "Your passenger tipped you KES 100". */
export function DriverTipNote({ rideId }: { rideId: string }) {
  const tip = useRideTip(rideId);
  const t = tip.data;
  if (t?.status !== 'paid') return null;
  return <Notice tone="success" text={`Your passenger tipped you ${formatMoney(t.amount, t.currency)} 🎉 It is added to your balance.`} />;
}
