import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Chip, ErrorMessage, Input, Loading, Notice, Pill } from '@/components';
import { AdminPage, Table } from '@/features/admin/AdminPage';
import { useMarkets } from '@/features/markets';
import { confirm } from '@/lib/confirm';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

const AUDIENCES = [
  { key: 'drivers', label: 'All drivers' },
  { key: 'online_drivers', label: 'Drivers online now' },
  { key: 'riders', label: 'All riders' },
  { key: 'everyone', label: 'Everyone' },
] as const;
type Audience = (typeof AUDIENCES)[number]['key'];
const audienceLabel = (a: string) => AUDIENCES.find((x) => x.key === a)?.label ?? a;

/**
 * Admin: send a message to many people at once. Each person gets a notification, and it shows at the top
 * of their home screen for 7 days until they close it. Rules: supabase/migrations/20261204000002_broadcasts.sql.
 */
export default function AdminMessages() {
  const qc = useQueryClient();
  const markets = useMarkets().data ?? [];
  const [audience, setAudience] = useState<Audience>('drivers');
  const [market, setMarket] = useState<string>('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const count = useQuery({
    queryKey: ['broadcast-count', audience, market],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_broadcast_count', { p_audience: audience, p_market: market || undefined });
      if (error) throw error;
      return data;
    },
  });
  const history = useQuery({
    queryKey: ['broadcasts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('broadcasts').select('*').order('created_at', { ascending: false }).limit(30);
      if (error) throw error;
      return data;
    },
  });
  const send = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('admin_send_broadcast', { p_audience: audience, p_market: market, p_title: title, p_body: body });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      setTitle('');
      setBody('');
      qc.invalidateQueries({ queryKey: ['broadcasts'] });
    },
  });
  const ready = title.trim().length >= 3 && body.trim().length >= 3;
  const where = market ? markets.find((m) => m.code === market)?.name ?? market : 'all countries';

  return (
    <AdminPage
      title="Messages"
      subtitle="Send a notification to many drivers or riders at once, e.g. “Busy at JKIA tonight, go online!” or a new promo code."
      onRefresh={() => { history.refetch(); count.refetch(); }}
      refreshing={history.isRefetching}
    >
      <Card>
        <Text style={[type.label, { marginBottom: space.sm }]}>Send to</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
          {AUDIENCES.map((a) => <Chip key={a.key} label={a.label} selected={audience === a.key} onPress={() => setAudience(a.key)} />)}
        </View>
        <Text style={[type.label, { marginBottom: space.sm }]}>Where</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
          <Chip label="All countries" selected={!market} onPress={() => setMarket('')} />
          {markets.filter((m) => m.is_active).map((m) => <Chip key={m.code} label={m.name} selected={market === m.code} onPress={() => setMarket(m.code)} />)}
        </View>
        <Input label="Title (short)" value={title} onChangeText={setTitle} maxLength={80} placeholder="Busy at JKIA tonight" />
        <Input label="Message" value={body} onChangeText={setBody} maxLength={300} multiline
          placeholder="Many riders are waiting at the airport. Go online to get trips!" />
        <Text style={[type.small, { marginBottom: space.sm }]}>
          {count.data == null ? 'Counting…' : `This will reach ${count.data} ${count.data === 1 ? 'person' : 'people'}.`}
        </Text>
        <ErrorMessage error={send.error ?? count.error} />
        {send.isSuccess ? <Notice tone="success" text={`Sent to ${send.data.recipients} ${send.data.recipients === 1 ? 'person' : 'people'}.`} /> : null}
        <Button title="Send message" variant="dark" disabled={!ready || !count.data} loading={send.isPending}
          onPress={() => confirm('Send this message?', `“${title.trim()}” goes to ${count.data ?? 0} people (${audienceLabel(audience).toLowerCase()}, ${where}). This cannot be undone.`, () => send.mutate())} style={{ alignSelf: 'flex-start' }} />
      </Card>

      <Text style={[type.h3, { marginTop: space.lg }]}>Sent messages</Text>
      {history.isLoading ? <Loading /> : null}
      {history.data && !history.data.length ? <Text style={type.small}>No messages sent yet.</Text> : null}
      {history.data?.length ? (
        <Table
          headers={['When', 'To', 'Message', 'People']}
          rows={history.data.map((b) => [
            formatDateTime(b.created_at),
            <Pill key="a" text={`${audienceLabel(b.audience)}${b.market_code ? ` · ${markets.find((m) => m.code === b.market_code)?.name ?? b.market_code}` : ''}`} />,
            `${b.title}: ${b.body}`,
            String(b.recipients),
          ])}
        />
      ) : null}
    </AdminPage>
  );
}
