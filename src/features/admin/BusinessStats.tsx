import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, Chip, ErrorMessage, Loading, Row } from '@/components';
import { formatMoney } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';
import type { Market } from '@/features/markets';
import { Stat } from './AdminPage';

type Summary = {
  requested: number; completed: number; cancelled: number; no_driver: number; trip_value: number; lift_me_earnings: number;
  driver_earnings: number; promo_cost: number; cancellation_fees: number; active_drivers: number; new_riders: number; new_drivers: number;
};
type Bucket = { start: string; trips: number; trip_value: number; lift_me_earnings: number };
type Stats = {
  currency: string; currency_decimals: number; unit: 'day' | 'week' | 'month';
  current: Summary; previous: Summary; series: Bucket[];
  by_ride_type: { ride_type: string; name: string; trips: number; trip_value: number }[];
  top_drivers: { driver_id: string; name: string; trips: number; earnings: number }[];
};

const PERIODS = [
  { key: 'week', label: 'Last 7 days', prev: 'previous 7 days' },
  { key: 'month', label: 'Last 30 days', prev: 'previous 30 days' },
  { key: 'quarter', label: 'Last 13 weeks', prev: 'previous 13 weeks' },
  { key: 'year', label: 'Last 12 months', prev: 'previous 12 months' },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];

const MEASURES = [
  { key: 'trips', label: 'Trips', money: false },
  { key: 'trip_value', label: 'Trip value', money: true },
  { key: 'lift_me_earnings', label: 'Lift Me earnings', money: true },
] as const;
type MeasureKey = (typeof MEASURES)[number]['key'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Bucket start comes as a local date-time ("2026-11-23T00:00:00"); read the date part only, no time-zone shifts. */
function bucketLabel(start: string, unit: Stats['unit'], long = false): string {
  const [y, m, d] = start.slice(0, 10).split('-').map(Number);
  if (unit === 'month') return `${MONTHS[m - 1]}${long ? ` ${y}` : ''}`;
  if (unit === 'week') return `${long ? 'Week of ' : ''}${d} ${MONTHS[m - 1]}`;
  return `${d} ${MONTHS[m - 1]}`;
}

/** "+25% vs previous 7 days" — text, so the direction never depends on colour. */
function change(now: number, before: number, prevLabel: string): string {
  if (!before) return now ? `New this period (none in the ${prevLabel})` : `None in the ${prevLabel} either`;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  return `${pct > 0 ? '▲ +' : pct < 0 ? '▼ ' : ''}${pct}% vs ${prevLabel}`;
}

/** Admin Overview → Business: how the market is doing over a period, compared with the period before. */
export function BusinessStats({ market }: { market: Market }) {
  const [period, setPeriod] = useState<PeriodKey>('week');
  const [measure, setMeasure] = useState<MeasureKey>('trips');
  const q = useQuery({
    queryKey: ['admin-business', market.code, period],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_business_stats', { p_market_code: market.code, p_period: period });
      if (error) throw error;
      return data as unknown as Stats;
    },
  });
  const s = q.data;
  const p = PERIODS.find((x) => x.key === period)!;
  const money = (n: number) => formatMoney(n, s?.currency ?? market.currency, s?.currency_decimals ?? market.currency_decimals);

  return (
    <View style={{ marginTop: space.lg }}>
      <Text style={[type.h2, { marginBottom: space.sm }]}>Business</Text>
      <View style={styles.filters}>
        {PERIODS.map((x) => <Chip key={x.key} label={x.label} selected={period === x.key} onPress={() => setPeriod(x.key)} />)}
      </View>
      {q.isLoading ? <Loading /> : null}
      <ErrorMessage error={q.error} onRetry={() => q.refetch()} />
      {s ? (
        <>
          <View style={styles.tiles}>
            <Stat label="Completed trips" value={s.current.completed} hint={change(s.current.completed, s.previous.completed, p.prev)} />
            <Stat label="Trip value" value={money(s.current.trip_value)} hint={change(s.current.trip_value, s.previous.trip_value, p.prev)} />
            <Stat label="Lift Me earnings" value={money(s.current.lift_me_earnings)} hint={change(s.current.lift_me_earnings, s.previous.lift_me_earnings, p.prev)} />
            <Stat label="Paid to drivers" value={money(s.current.driver_earnings)} hint={`${s.current.active_drivers} ${s.current.active_drivers === 1 ? 'driver' : 'drivers'} did trips`} />
            <Stat label="New riders" value={s.current.new_riders} hint={change(s.current.new_riders, s.previous.new_riders, p.prev)} />
            <Stat label="New drivers approved" value={s.current.new_drivers} hint={change(s.current.new_drivers, s.previous.new_drivers, p.prev)} />
            <Stat
              label="Requests completed"
              value={s.current.requested ? `${Math.round((s.current.completed / s.current.requested) * 100)}%` : '—'}
              hint={`${s.current.requested} requested · ${s.current.cancelled} cancelled · ${s.current.no_driver} no driver`}
            />
            <Stat label="Promo codes cost" value={money(s.current.promo_cost)} hint={`Cancellation fees: ${money(s.current.cancellation_fees)}`} />
          </View>

          <TrendCard stats={s} measure={measure} setMeasure={setMeasure} money={money} />

          <View style={styles.twoCols}>
            <Card style={styles.col}>
              <Text style={[type.h3, { marginBottom: space.sm }]}>Trips by ride type</Text>
              {s.by_ride_type.length ? (
                <ShareBars rows={s.by_ride_type.map((r) => ({ key: r.ride_type, label: r.name, value: r.trips, note: money(r.trip_value) }))} />
              ) : (
                <Text style={type.small}>No completed trips in this period.</Text>
              )}
            </Card>
            <Card style={styles.col}>
              <Text style={[type.h3, { marginBottom: space.sm }]}>Top drivers</Text>
              {s.top_drivers.length ? (
                s.top_drivers.map((d, i) => (
                  <Row key={d.driver_id} label={`${i + 1}. ${d.name}`} value={`${d.trips} trips · ${money(d.earnings)}`} />
                ))
              ) : (
                <Text style={type.small}>No completed trips in this period.</Text>
              )}
            </Card>
          </View>
        </>
      ) : null}
    </View>
  );
}

/** One measure over time as bars (one series, one colour). Tap or hover a bar for its exact value; "Table" lists them all. */
function TrendCard({ stats: s, measure, setMeasure, money }: {
  stats: Stats; measure: MeasureKey; setMeasure: (m: MeasureKey) => void; money: (n: number) => string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const m = MEASURES.find((x) => x.key === measure)!;
  const fmt = (n: number) => (m.money ? money(n) : String(n));
  const values = s.series.map((b) => Number(b[measure]) || 0);
  const max = Math.max(...values, 0);
  const shown = active ?? values.length - 1;
  const every = Math.ceil(s.series.length / 7); // at most ~7 date labels under the bars

  return (
    <Card>
      <View style={styles.trendHead}>
        <View style={styles.filters}>
          {MEASURES.map((x) => <Chip key={x.key} label={x.label} selected={measure === x.key} onPress={() => setMeasure(x.key)} />)}
        </View>
        <Chip label={asTable ? 'Chart' : 'Table'} onPress={() => setAsTable(!asTable)} />
      </View>
      {asTable ? (
        s.series.map((b, i) => <Row key={b.start} label={bucketLabel(b.start, s.unit, true)} value={fmt(values[i])} />)
      ) : (
        <>
          {/* The value read-out: the hovered/tapped bar, or the latest one. */}
          <Text style={type.small}>{bucketLabel(s.series[shown]?.start ?? '', s.unit, true)}</Text>
          <Text style={styles.readout}>{fmt(values[shown] ?? 0)}</Text>
          <View style={styles.plot} accessibilityRole="image" accessibilityLabel={`${m.label} per ${s.unit}. Highest: ${fmt(max)}.`}>
            <Text style={styles.maxLabel}>{max ? fmt(max) : ''}</Text>
            <View style={styles.gridTop} />
            <View style={styles.bars}>
              {values.map((v, i) => (
                <Pressable
                  key={s.series[i].start}
                  style={styles.barSlot}
                  onPress={() => setActive(i)}
                  onHoverIn={() => setActive(i)}
                  onHoverOut={() => setActive(null)}
                  accessibilityLabel={`${bucketLabel(s.series[i].start, s.unit, true)}: ${fmt(v)}`}
                >
                  <View
                    style={[
                      styles.bar,
                      { height: max ? `${Math.max((v / max) * 100, v > 0 ? 2 : 0)}%` : 0 },
                      shown === i && styles.barActive,
                    ]}
                  />
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.xAxis}>
            {s.series.map((b, i) => (
              <Text key={b.start} style={styles.xLabel} numberOfLines={1}>
                {i % every === 0 || i === s.series.length - 1 ? bucketLabel(b.start, s.unit) : ''}
              </Text>
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

/** Horizontal bars for parts of a whole (trips per ride type), labelled directly. */
function ShareBars({ rows }: { rows: { key: string; label: string; value: number; note: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((r) => (
        <View key={r.key}>
          <View style={styles.shareHead}>
            <Text style={type.body}>{r.label}</Text>
            <Text style={type.small}>{r.value} trips ({Math.round((r.value / total) * 100)}%) · {r.note}</Text>
          </View>
          <View style={styles.shareTrack}>
            <View style={[styles.shareFill, { width: `${(r.value / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.md },
  trendHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm, flexWrap: 'wrap' },
  readout: { fontFamily: fonts.bold, fontSize: 24, color: colors.text, marginBottom: space.sm },
  plot: { height: 180, justifyContent: 'flex-end', borderBottomWidth: 1, borderColor: colors.border },
  maxLabel: { position: 'absolute', top: -2, right: 0, fontFamily: fonts.regular, fontSize: 11, color: colors.secondary },
  gridTop: { position: 'absolute', top: 14, left: 0, right: 0, height: 1, backgroundColor: colors.border, opacity: 0.6 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 160, gap: 2 },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: colors.text, borderTopLeftRadius: 4, borderTopRightRadius: 4, minWidth: 2 },
  barActive: { backgroundColor: colors.brandPressed },
  xAxis: { flexDirection: 'row', gap: 2, marginTop: 4 },
  xLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 10, color: colors.secondary, overflow: 'visible' },
  twoCols: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  col: { flexGrow: 1, flexBasis: 320 },
  shareHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap', marginBottom: 4 },
  shareTrack: { height: 10, backgroundColor: colors.ivory, borderRadius: radius.sm, overflow: 'hidden' },
  shareFill: { height: '100%', backgroundColor: colors.text, borderRadius: 4 },
});
