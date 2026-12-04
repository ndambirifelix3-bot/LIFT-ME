import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Chip, ErrorMessage, Loading } from '@/components';
import { AdminPage, Table } from '@/features/admin/AdminPage';
import { DemandMap } from '@/features/admin/DemandMap';
import type { DemandCell } from '@/features/admin/DemandMap.types';
import { AdminMarketSwitcher, useAdminMarket } from '@/features/admin/market';
import { colors, fonts, radius, space, type } from '@/theme';

type Demand = {
  totals: { requests: number; missed: number; completed: number };
  cells: DemandCell[];
  hours: { hour: number; requests: number; missed: number }[];
  places: { place: string; requests: number; missed: number }[];
  drivers_online: { lat: number; lng: number }[];
};
const DAYS = [7, 30, 90] as const;
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Admin: where and when people ask for rides, and where nobody took them. Rules: 20261205000002_demand_map.sql. */
export default function AdminDemand() {
  const market = useAdminMarket();
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const [mode, setMode] = useState<'requests' | 'missed'>('requests');
  const q = useQuery({
    queryKey: ['admin-demand', market?.code, days],
    enabled: !!market,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_demand', { p_market: market!.code, p_days: days });
      if (error) throw error;
      return data as unknown as Demand;
    },
  });
  const d = q.data;
  const maxHour = Math.max(1, ...(d?.hours.map((h) => h.requests) ?? [1]));
  const busiest = d ? [...d.hours].sort((a, b) => b.requests - a.requests)[0] : undefined;
  const missedShare = d && d.totals.requests ? Math.round((100 * d.totals.missed) / d.totals.requests) : 0;

  return (
    <AdminPage
      title={market ? `Demand map · ${market.name}` : 'Demand map'}
      subtitle="Where and when people ask for rides. 'Missed' means nobody took the ride (no driver found, or the rider gave up waiting). Use it to tell drivers where and when to be online."
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
    >
      <AdminMarketSwitcher />
      <View style={styles.chips}>
        {DAYS.map((n) => <Chip key={n} label={`Last ${n} days`} selected={days === n} onPress={() => setDays(n)} />)}
      </View>
      {q.isLoading ? <Loading /> : null}
      <ErrorMessage error={q.error} onRetry={() => q.refetch()} />
      {d && market ? (
        <>
          <View style={styles.stats}>
            <Stat label="Requests" value={String(d.totals.requests)} />
            <Stat label="Completed" value={String(d.totals.completed)} />
            <Stat label="Missed" value={`${d.totals.missed} (${missedShare}%)`} bad={missedShare >= 20} />
            <Stat label="Drivers online now" value={String(d.drivers_online.length)} />
          </View>

          <Card>
            <View style={styles.chips}>
              <Chip label="All requests" selected={mode === 'requests'} onPress={() => setMode('requests')} />
              <Chip label="Missed only" selected={mode === 'missed'} onPress={() => setMode('missed')} />
            </View>
            <View style={{ marginTop: space.md }}>
              <DemandMap center={{ lat: market.center_lat ?? d.cells[0]?.lat ?? 0, lng: market.center_lng ?? d.cells[0]?.lng ?? 0 }} cells={d.cells} drivers={d.drivers_online} mode={mode} />
            </View>
            <Text style={[type.small, { marginTop: space.sm }]}>
              {mode === 'missed' ? 'Orange = missed requests (darker = more).' : 'Light → dark pink = more requests.'} Black dots = drivers online now.
              Pickups are grouped into squares of about 100 m.
            </Text>
          </Card>

          <Card>
            <Text style={type.h3}>Busiest hours</Text>
            <Text style={[type.small, { marginBottom: space.md }]}>
              {busiest && busiest.requests ? `Most requests around ${hourLabel(busiest.hour)} (${market.name} time). ` : ''}
              The red part is missed requests.
            </Text>
            <View style={styles.bars} accessibilityRole="image"
              accessibilityLabel={`Requests by hour: ${d.hours.filter((h) => h.requests).map((h) => `${hourLabel(h.hour)} ${h.requests}`).join(', ') || 'none'}`}>
              {d.hours.map((h) => (
                <View key={h.hour} style={styles.barCol}>
                  <View style={[styles.bar, { height: `${(100 * h.requests) / maxHour}%` }]}>
                    <View style={[styles.barMissed, { height: h.requests ? `${(100 * h.missed) / h.requests}%` : 0 }]} />
                  </View>
                </View>
              ))}
            </View>
            <View style={styles.axis}>
              {[0, 6, 12, 18, 23].map((h) => <Text key={h} style={styles.axisText}>{hourLabel(h)}</Text>)}
            </View>
          </Card>

          <Card>
            <Text style={[type.h3, { marginBottom: space.sm }]}>Busiest pickup places</Text>
            {d.places.length ? (
              <Table headers={['Place', 'Requests', 'Missed']}
                rows={d.places.map((p) => [p.place || '—', String(p.requests), p.missed ? `${p.missed} (${Math.round((100 * p.missed) / p.requests)}%)` : '0'])} />
            ) : <Text style={type.small}>No requests in these days.</Text>}
          </Card>
        </>
      ) : null}
    </AdminPage>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={type.small}>{label}</Text>
      <Text style={[styles.statValue, bad && { color: colors.error }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  stats: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  stat: { flexGrow: 1, flexBasis: 140, backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md },
  statValue: { fontFamily: fonts.bold, fontSize: 22, color: colors.text, marginTop: 2 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 2 },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: colors.brand, borderTopLeftRadius: 3, borderTopRightRadius: 3, justifyContent: 'flex-end', overflow: 'hidden', minHeight: 1 },
  barMissed: { backgroundColor: colors.error },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  axisText: { fontFamily: fonts.regular, fontSize: 11, color: colors.secondary },
});
