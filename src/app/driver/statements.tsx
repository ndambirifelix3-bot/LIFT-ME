import { useQuery } from '@tanstack/react-query';
import { Text, View } from 'react-native';
import { Card, EmptyState, ErrorMessage, Header, Loading, Row, Screen } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { weekLabel } from '@/features/driver/statements';
import { formatMoney } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

/** Driver: one summary per week (made every Monday morning, also sent as a notification). */
export default function DriverStatements() {
  const { session } = useAuth();
  const list = useQuery({
    queryKey: ['driver-statements', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.from('driver_statements').select('*').order('week_start', { ascending: false }).limit(26);
      if (error) throw error;
      return data;
    },
  });

  return (
    <Screen onRefresh={() => list.refetch()} refreshing={list.isRefetching}>
      <Header title="Weekly statements" subtitle="Every Monday morning you get a summary of the week before" back />
      {list.isLoading ? <Loading /> : null}
      <ErrorMessage error={list.error} onRetry={() => list.refetch()} />
      {list.data && !list.data.length ? (
        <EmptyState icon="document-text-outline" title="No statements yet" message="Your first one arrives on the Monday after your first week of trips." />
      ) : null}
      {list.data?.map((s) => {
        const money = (n: number) => formatMoney(n, s.currency, s.currency_decimals);
        return (
          <Card key={s.week_start}>
            <Text style={[type.h3, { marginBottom: space.sm }]}>{weekLabel(s.week_start)}</Text>
            <Row label="Trips" value={`${s.trips}${s.cash_trips ? ` (${s.cash_trips} paid in cash)` : ''}`} />
            <Row label="Riders paid" value={money(s.fares)} />
            <Row label="Lift Me commission" value={money(s.commission)} />
            <Row label="You earned" value={money(s.earnings)} bold />
            {s.tips ? <Row label="Tips" value={money(s.tips)} /> : null}
            <View style={{ marginTop: space.sm }}>
              <Text style={type.small}>
                {s.balance < 0 ? `On Monday you owed Lift Me ${money(-s.balance)}.`
                  : s.balance > 0 ? `On Monday Lift Me owed you ${money(s.balance)}.` : 'On Monday your balance was settled.'}
              </Text>
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
