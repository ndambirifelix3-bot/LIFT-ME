import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Platform, Share, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorMessage, Notice } from '@/components';
import { AdminPage } from '@/features/admin/AdminPage';
import { csvFileName, toCsv, type CsvRow } from '@/features/admin/csv';
import { useMarkets } from '@/features/markets';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

/** What can be downloaded. Columns are decided in the database: 20261205000001_admin_export.sql. */
const KINDS = [
  { id: 'rides', label: 'Rides', about: 'Every ride: date, rider, driver, route, fare, promo, commission, driver earnings, payment.' },
  { id: 'payments', label: 'Payments', about: 'Every M-Pesa, card and cash payment, with M-Pesa receipt numbers. Good for checking against the bank.' },
  { id: 'driver_money', label: 'Driver money', about: 'Each driver wallet entry: commission owed, driver payments, payouts, tips, corrections.' },
  { id: 'drivers', label: 'Drivers', about: 'All drivers with phone, status, vehicle and plate, plus trips and earnings in the chosen dates.' },
  { id: 'tips', label: 'Tips', about: 'Every tip: rider, driver, amount and how it was paid.' },
] as const;
type Kind = (typeof KINDS)[number]['id'];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function ranges(today = new Date()) {
  const y = today.getFullYear();
  const m = today.getMonth();
  const daysAgo = (n: number) => new Date(y, m, today.getDate() - n);
  return [
    { id: 'this_month', label: 'This month', from: iso(new Date(y, m, 1)), to: iso(today) },
    { id: 'last_month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { id: 'last_7', label: 'Last 7 days', from: iso(daysAgo(6)), to: iso(today) },
    { id: 'last_30', label: 'Last 30 days', from: iso(daysAgo(29)), to: iso(today) },
    { id: 'this_year', label: 'This year', from: iso(new Date(y, 0, 1)), to: iso(today) },
  ];
}

/** Admin: download rides, payments, driver money, drivers or tips as a CSV file (opens in Excel / Google Sheets). */
export default function AdminDownloads() {
  const markets = useMarkets();
  const [kind, setKind] = useState<Kind>('rides');
  const [market, setMarket] = useState<string | null>(null);
  const [rangeId, setRangeId] = useState('this_month');
  const range = ranges().find((r) => r.id === rangeId)!;

  const download = useMutation({
    mutationFn: async () => {
      // p_market null = every market (the generated type doesn't know the parameter may be null).
      const { data, error } = await supabase.rpc('admin_export', { p_kind: kind, p_market: market as string, p_from: range.from, p_to: range.to });
      if (error) throw error;
      const rows = (data ?? []) as CsvRow[];
      const csv = toCsv(rows);
      const name = csvFileName(kind, market, range.from, range.to);
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      } else {
        await Share.share({ title: name, message: csv });
      }
      return { rows: rows.length, name };
    },
  });

  const about = KINDS.find((k) => k.id === kind)!.about;
  return (
    <AdminPage title="Downloads" subtitle="Download your data as a spreadsheet file (CSV). It opens in Excel or Google Sheets. Times are each country's local time.">
      <Card>
        <Text style={[type.label, { marginBottom: space.xs }]}>What</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          {KINDS.map((k) => <Chip key={k.id} label={k.label} selected={kind === k.id} onPress={() => { setKind(k.id); download.reset(); }} />)}
        </View>
        <Text style={[type.small, { marginTop: space.sm }]}>{about}</Text>

        <Text style={[type.label, { marginTop: space.lg, marginBottom: space.xs }]}>Country / city</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          <Chip label="All" selected={market === null} onPress={() => { setMarket(null); download.reset(); }} />
          {markets.data?.map((m) => (
            <Chip key={m.code} label={m.name} selected={market === m.code} onPress={() => { setMarket(m.code); download.reset(); }} />
          ))}
        </View>

        <Text style={[type.label, { marginTop: space.lg, marginBottom: space.xs }]}>Dates</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
          {ranges().map((r) => <Chip key={r.id} label={r.label} selected={rangeId === r.id} onPress={() => { setRangeId(r.id); download.reset(); }} />)}
        </View>
        <Text style={[type.small, { marginTop: space.sm }]}>{range.from} to {range.to}</Text>

        <Button title="Download CSV" variant="dark" onPress={() => download.mutate()} loading={download.isPending} style={{ marginTop: space.lg }} />
        <ErrorMessage error={download.error} />
        {download.data ? (
          <Notice tone={download.data.rows ? 'success' : 'brand'}
            text={download.data.rows ? `Downloaded ${download.data.rows} rows (${download.data.name}).` : 'Nothing found for these choices. The file is empty.'} />
        ) : null}
      </Card>
      <Text style={type.small}>Each download is recorded in the admin log, because the files contain names and phone numbers. Keep them safe and delete them when you no longer need them.</Text>
    </AdminPage>
  );
}
