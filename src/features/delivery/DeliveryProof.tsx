import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';
import type { Tables } from '@/types/database';

type Proof = Tables<'delivery_proofs'>;
type RideTimes = {
  id: string;
  service: string;
  status: string;
  requested_at: string;
  accepted_at: string | null;
  arrived_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  service_details?: unknown;
};

export function useDeliveryProofs(rideId: string, live: boolean) {
  const q = useQuery({
    queryKey: ['delivery-proofs', rideId],
    queryFn: async () => {
      const { data, error } = await supabase.from('delivery_proofs').select('*').eq('ride_id', rideId).order('created_at');
      if (error) throw error;
      const signed = await Promise.all(
        data.map(async (p) => {
          const { data: s } = await supabase.storage.from('delivery-proofs').createSignedUrl(p.photo_path, 60 * 30);
          return { ...p, url: s?.signedUrl ?? null };
        }),
      );
      return signed;
    },
  });
  // New proofs appear as the courier adds them.
  useEffect(() => {
    if (!live) return;
    const ch = supabase
      .channel(`proofs-${rideId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_proofs', filter: `ride_id=eq.${rideId}` }, () => q.refetch())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideId, live]);
  return q;
}

const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

function Step({ done, title, at, children }: { done: boolean; title: string; at?: string | null; children?: React.ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={[styles.dot, done && styles.dotDone]}>{done ? <Ionicons name="checkmark" size={12} color={colors.white} /> : null}</View>
      <View style={{ flex: 1 }}>
        <View style={styles.stepHead}>
          <Text style={[styles.stepTitle, !done && { color: colors.secondary }]}>{title}</Text>
          {done && at ? <Text style={type.small}>{time(at)}</Text> : null}
        </View>
        {children}
      </View>
    </View>
  );
}

function ProofPhoto({ p, admin }: { p: Proof & { url: string | null }; admin: boolean }) {
  const facts = [
    p.sealed ? 'Bag sealed' : null,
    p.kind === 'pickup' && p.code_used ? 'Sender’s PIN checked' : null,
    p.kind === 'dropoff' ? (p.code_used ? 'Receiver’s code checked' : 'Left at the door') : null,
    p.distance_m != null ? `GPS: ${p.distance_m < 1000 ? `${p.distance_m} m` : `${(p.distance_m / 1000).toFixed(1)} km`} from the ${p.kind === 'pickup' ? 'pickup' : 'drop-off'}` : null,
  ].filter(Boolean);
  return (
    <View style={styles.proof}>
      {p.url ? (
        <Pressable onPress={() => Linking.openURL(p.url!)} accessibilityRole="imagebutton" accessibilityLabel={`Open the ${p.kind === 'pickup' ? 'pickup' : 'drop-off'} photo`}>
          <Image source={{ uri: p.url }} style={styles.photo} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        {facts.map((f) => <Text key={f} style={type.small}>✓ {f}</Text>)}
        {admin && p.lat != null && p.lng != null ? (
          <Text style={[type.small, styles.link]} onPress={() => Linking.openURL(`https://www.google.com/maps?q=${p.lat},${p.lng}`)}>
            See where the photo was taken
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Proof of delivery: a timeline with the courier's pickup and drop-off photos. Shown to the customer
 * (live), the courier (trip summary) and admins (complaints).
 */
export function DeliveryProof({ ride, admin = false }: { ride: RideTimes; admin?: boolean }) {
  const live = ['accepted', 'arrived', 'in_progress'].includes(ride.status);
  const proofs = useDeliveryProofs(ride.id, live);
  if (ride.service !== 'delivery' && ride.service !== 'food') return null;
  const food = ride.service === 'food';
  const d = (ride.service_details ?? {}) as { place_name?: string };
  const pickup = proofs.data?.find((p) => p.kind === 'pickup');
  const dropoff = proofs.data?.find((p) => p.kind === 'dropoff');
  const cancelled = ride.status === 'cancelled' || ride.status === 'no_driver_found';

  return (
    <View style={styles.card}>
      <Text style={[type.h3, { marginBottom: space.md }]}>{food ? 'Your order' : 'Your package'} · proof of delivery</Text>
      <Step done title="Booked" at={ride.requested_at} />
      <Step done={!!ride.accepted_at} title="Courier on the way" at={ride.accepted_at} />
      <Step done={!!ride.arrived_at} title={food ? `At ${d.place_name ?? 'the restaurant'}` : 'At the pickup'} at={ride.arrived_at} />
      <Step done={!!pickup} title={food ? 'Order collected' : 'Package collected'} at={pickup?.created_at ?? ride.started_at}>
        {pickup ? <ProofPhoto p={pickup} admin={admin} /> : null}
      </Step>
      <Step done={!!dropoff} title="Delivered" at={dropoff?.created_at ?? ride.completed_at}>
        {dropoff ? <ProofPhoto p={dropoff} admin={admin} /> : null}
      </Step>
      {cancelled ? <Text style={[type.small, { color: colors.error }]}>This delivery was cancelled.</Text> : null}
      {!admin && dropoff ? (
        <Text style={[type.small, { marginTop: space.sm }]}>Something wrong or missing? Use Help on this trip within 24 hours and we’ll check the photos.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, marginBottom: space.md },
  step: { flexDirection: 'row', gap: space.md, paddingBottom: space.md },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  dotDone: { backgroundColor: colors.success, borderColor: colors.success },
  stepHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  stepTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  proof: { flexDirection: 'row', gap: space.md, marginTop: space.sm, alignItems: 'flex-start' },
  photo: { width: 112, height: 112, borderRadius: radius.md, backgroundColor: colors.ivory },
  link: { color: colors.brand, textDecorationLine: 'underline', marginTop: 4 },
});
