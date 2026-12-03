/**
 * "Left something behind?" on a finished trip.
 * Passenger reports it (up to 7 days after the trip) → the driver is notified and answers "found" / "not in my vehicle".
 * While the report is open, the trip chat opens again so they can arrange the return. Rules live in the database
 * (supabase/migrations/20261203000002_lost_items.sql).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useId, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Input, Notice } from '@/components';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';
import type { Tables } from '@/types/database';

export type LostItem = Tables<'lost_items'>;
export const LOST_ITEM_DAYS = 7;

export function isLostItemOpen(item: LostItem | null | undefined) {
  return !!item && (item.status === 'reported' || item.status === 'found');
}

/** The latest lost-item report on this ride (kept live). */
export function useLostItem(rideId: string | undefined, enabled = true) {
  const qc = useQueryClient();
  const instance = useId();
  const q = useQuery({
    queryKey: ['lost-item', rideId],
    enabled: !!rideId && enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('lost_items').select('*').eq('ride_id', rideId!)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (!rideId || !enabled) return;
    const ch = supabase
      .channel(`lost-${rideId}-${instance}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lost_items', filter: `ride_id=eq.${rideId}` }, () =>
        qc.invalidateQueries({ queryKey: ['lost-item', rideId] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [rideId, enabled, instance, qc]);
  return q;
}

function useLostAction<T>(rideId: string, fn: (args: T) => PromiseLike<{ error: unknown }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: T) => {
      const { error } = await fn(args);
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['lost-item', rideId] }),
  });
}

/** Passenger side, under the receipt of a completed trip. */
export function PassengerLostItem({ rideId, completedAt }: { rideId: string; completedAt: string | null }) {
  const item = useLostItem(rideId);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const report = useLostAction(rideId, (d: string) => supabase.rpc('report_lost_item', { p_ride_id: rideId, p_description: d }));
  const close = useLostAction(rideId, (id: string) => supabase.rpc('close_lost_item', { p_id: id }));
  const li = item.data;
  const [now] = useState(() => Date.now());
  const tooLate = !!completedAt && now - new Date(completedAt).getTime() > LOST_ITEM_DAYS * 86_400_000;

  if (item.isLoading) return null;
  if (li && li.status === 'reported') {
    return (
      <Card>
        <Text style={type.h3}>Lost item reported</Text>
        <Text style={[type.body, { marginVertical: space.sm }]}>“{li.description}”</Text>
        <Notice text="We told your driver. You will get a notification when they have checked the vehicle." />
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
          <Button small variant="outline" title="Message driver" onPress={() => router.push(`/passenger/chat/${rideId}`)} />
          <Button small variant="ghost" title="Cancel report" onPress={() => close.mutate(li.id)} loading={close.isPending} />
        </View>
        <ErrorMessage error={close.error} />
      </Card>
    );
  }
  if (li && li.status === 'found') {
    return (
      <Card>
        <Text style={type.h3}>Your driver found it 🎉</Text>
        <Text style={[type.body, { marginVertical: space.sm }]}>
          “{li.description}”{li.driver_note ? `\nDriver: “${li.driver_note}”` : ''}
        </Text>
        <Text style={type.small}>Message your driver to agree where and when to collect it.</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md, flexWrap: 'wrap' }}>
          <Button small variant="dark" title="Message driver" onPress={() => router.push(`/passenger/chat/${rideId}`)} />
          <Button small variant="outline" title="I got it back" onPress={() => close.mutate(li.id)} loading={close.isPending} />
        </View>
        <ErrorMessage error={close.error} />
      </Card>
    );
  }
  if (li && li.status === 'not_found') {
    return (
      <Notice
        tone="error"
        text={`Your driver checked and did not find “${li.description}” in the vehicle.${li.driver_note ? ` Driver: “${li.driver_note}”.` : ''} Need more help? Go to Help & safety.`}
      />
    );
  }
  if (li && li.status === 'returned') return <Notice tone="success" text={`You got your item back: “${li.description}”.`} />;
  if (tooLate) return null;

  return (
    <Card>
      {!open ? (
        <Button title="Left something behind?" variant="outline" onPress={() => setOpen(true)} />
      ) : (
        <>
          <Text style={type.h3}>What did you leave?</Text>
          <Text style={[type.small, { marginBottom: space.sm }]}>We will ask your driver to check the vehicle.</Text>
          <Input
            label="Describe the item"
            value={text}
            onChangeText={setText}
            placeholder="e.g. Black umbrella on the back seat"
            maxLength={500}
            multiline
          />
          <ErrorMessage error={report.error} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Send to driver" variant="dark" disabled={text.trim().length < 3} loading={report.isPending}
              onPress={() => report.mutate(text.trim(), { onSuccess: () => setText('') })} style={{ flex: 1 }} />
            <Button title="Cancel" variant="ghost" onPress={() => setOpen(false)} />
          </View>
        </>
      )}
    </Card>
  );
}

/** Driver side, on the trip summary. */
export function DriverLostItem({ rideId }: { rideId: string }) {
  const item = useLostItem(rideId);
  const [note, setNote] = useState('');
  const answer = useLostAction(rideId, (found: boolean) =>
    supabase.rpc('answer_lost_item', { p_id: item.data!.id, p_found: found, p_note: note.trim() || undefined }));
  const li = item.data;
  if (!li) return null;

  if (li.status === 'reported') {
    return (
      <Card style={{ borderWidth: 2 }}>
        <Text style={type.h3}>Passenger left something behind</Text>
        <Text style={[type.body, { marginVertical: space.sm }]}>“{li.description}”</Text>
        <Text style={[type.small, { marginBottom: space.sm }]}>Please check your vehicle and answer.</Text>
        <Input label="Note for the passenger (optional)" value={note} onChangeText={setNote} maxLength={300}
          placeholder="e.g. I have it, I'm in Westlands until 6pm" />
        <ErrorMessage error={answer.error} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="I found it" variant="dark" style={{ flex: 1 }} loading={answer.isPending && answer.variables} onPress={() => answer.mutate(true)} />
          <Button title="Not in my vehicle" variant="outline" style={{ flex: 1 }} loading={answer.isPending && !answer.variables} onPress={() => answer.mutate(false)} />
        </View>
      </Card>
    );
  }
  if (li.status === 'found') {
    return (
      <Card>
        <Text style={type.h3}>You found the passenger’s item</Text>
        <Text style={[type.body, { marginVertical: space.sm }]}>“{li.description}”</Text>
        <Text style={type.small}>Message the passenger to agree how they collect it. The chat closes when they confirm they got it.</Text>
        <Button small variant="dark" title="Message passenger" style={{ alignSelf: 'flex-start', marginTop: space.md }}
          onPress={() => router.push(`/driver/chat/${rideId}`)} />
      </Card>
    );
  }
  if (li.status === 'returned') return <Notice tone="success" text={`The passenger got their item back. Thank you!`} />;
  return null;
}
