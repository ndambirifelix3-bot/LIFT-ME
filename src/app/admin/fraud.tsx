import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, EmptyState, ErrorMessage, Loading, Pill } from '@/components';
import { AdminPage } from '@/features/admin/AdminPage';
import { AdminMarketSwitcher, useAdminMarket } from '@/features/admin/market';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

/** What each check means, in plain words, for the admin deciding what to do. */
const ADVICE: Record<string, string> = {
  pair_repeat: 'Could be a regular customer, or fake trips to earn bonuses, promos or good ratings. Look at the trips and call both.',
  short_trips: 'Trips ended almost at once. Could be test trips or trips started and ended without really driving.',
  fee_farming: 'The driver often ends up collecting cancellation or no-show fees. Check whether they really went to the pickup.',
  driver_cancels: 'Cancelling after accepting annoys riders. It can also be a trick to choose only the best trips.',
  referral_ring: 'Several new riders invited by the same person rode with the same driver: possibly fake accounts to collect invite rewards.',
  promo_driver: 'Most of this driver’s trips use discount codes. Check that the riders are real.',
};
const DAYS = [7, 30, 90] as const;

/** Admin: patterns worth a closer look. Nothing is blocked automatically. Rules: 20261204000004_fraud_checks.sql. */
export default function AdminFraud() {
  const market = useAdminMarket();
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const flags = useQuery({
    queryKey: ['fraud-flags', market?.code, days],
    enabled: !!market,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_fraud_flags', { p_market: market!.code, p_days: days });
      if (error) throw error;
      return data;
    },
  });

  return (
    <AdminPage
      title={market ? `Fraud checks · ${market.name}` : 'Fraud checks'}
      subtitle="Patterns that are worth a closer look. Nothing is blocked automatically: check the trips, call the people, then decide (for example suspend the account)."
      onRefresh={() => flags.refetch()}
      refreshing={flags.isRefetching}
    >
      <AdminMarketSwitcher />
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        {DAYS.map((d) => <Chip key={d} label={`Last ${d} days`} selected={days === d} onPress={() => setDays(d)} />)}
      </View>
      {flags.isLoading ? <Loading /> : null}
      <ErrorMessage error={flags.error} onRetry={() => flags.refetch()} />
      {flags.data && !flags.data.length ? (
        <EmptyState icon="shield-checkmark-outline" title="Nothing suspicious" message={`No warning signs in the last ${days} days.`} />
      ) : null}
      {flags.data?.map((f, i) => (
        <Card key={`${f.kind}-${f.driver_id}-${f.passenger_id}-${i}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginBottom: space.xs }}>
            <Pill text={f.severity === 'high' ? 'Look now' : 'Check'} tone={f.severity === 'high' ? 'bad' : 'wait'} />
            <Text style={[type.h3, { flexShrink: 1 }]}>{f.title}</Text>
          </View>
          <Text style={type.body}>{f.detail}</Text>
          {f.driver_name ? <Text style={type.small}>Driver: {f.driver_name}</Text> : null}
          {f.passenger_name ? <Text style={type.small}>{f.kind === 'referral_ring' ? 'Invited by' : 'Rider'}: {f.passenger_name}</Text> : null}
          {f.last_at ? <Text style={type.small}>Latest: {formatDateTime(f.last_at)}</Text> : null}
          <Text style={[type.small, { marginTop: space.sm }]}>{ADVICE[f.kind] ?? ''}</Text>
          {f.driver_id ? (
            <Button small variant="outline" title="Open driver" style={{ alignSelf: 'flex-start', marginTop: space.sm }}
              onPress={() => router.push(`/admin/drivers/${f.driver_id}`)} />
          ) : null}
        </Card>
      ))}
    </AdminPage>
  );
}
