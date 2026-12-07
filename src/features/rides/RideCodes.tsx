import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizePhone } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';
import type { RideDetails } from './types';

/** The passenger's secret codes for a ride (only the passenger can read them). */
export function useRideSecrets(rideId: string | undefined) {
  return useQuery({
    queryKey: ['ride-secrets', rideId],
    enabled: !!rideId,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from('ride_secrets').select('start_pin, delivery_code').eq('ride_id', rideId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

function Digits({ code }: { code: string }) {
  return (
    <View style={styles.digits} accessibilityLabel={code.split('').join(' ')}>
      {code.split('').map((d, i) => (
        <View key={i} style={styles.digit}><Text style={styles.digitText}>{d}</Text></View>
      ))}
    </View>
  );
}

/** Passenger: "Your ride PIN" while the driver is on the way / waiting. */
export function RidePinCard({ details }: { details: RideDetails }) {
  const secrets = useRideSecrets(details.ride.id);
  const pin = secrets.data?.start_pin;
  if (!pin || !details.market?.ride_pin_required) return null;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="shield-checkmark" size={22} color={colors.black} />
        <Text style={type.h3}>Your ride PIN</Text>
      </View>
      <Digits code={pin} />
      <Text style={[type.small, styles.center]}>Tell your driver this PIN when you get in. The trip can only start with it — never share it before you meet.</Text>
    </View>
  );
}

/** Passenger (sender): the receiver's delivery code, with buttons to send it to them. */
export function DeliveryCodeCard({ details }: { details: RideDetails }) {
  const secrets = useRideSecrets(details.ride.id);
  const code = secrets.data?.delivery_code;
  const d = (details.ride.service_details ?? {}) as { receiver_name?: string; receiver_phone?: string; leave_at_door?: boolean; place_name?: string };
  const food = details.ride.service === 'food';
  if (!code || !details.market?.delivery_code_required || (food && d.leave_at_door)) return null;
  const phone = d.receiver_phone ? normalizePhone(d.receiver_phone, details.market.phone_country_code) ?? d.receiver_phone : null;
  const text = food
    ? `Hi${d.receiver_name ? ` ${d.receiver_name}` : ''}, a Lift Me courier is bringing your food${d.place_name ? ` from ${d.place_name}` : ''}. Give the courier this code when it arrives: ${code}`
    : `Hi${d.receiver_name ? ` ${d.receiver_name}` : ''}, a Lift Me driver is bringing you a package. Give the driver this delivery code when you receive it: ${code}`;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="cube" size={22} color={colors.black} />
        <Text style={type.h3}>Delivery code</Text>
      </View>
      <Digits code={code} />
      <Text style={[type.small, styles.center]}>
        {food && !d.receiver_name && !phone
          ? 'Give the courier this code when your food arrives. They can only finish the delivery with it.'
          : `Send this code to ${d.receiver_name || 'the receiver'}. The ${food ? 'courier' : 'driver'} can only finish the delivery when the receiver gives them this code.`}
      </Text>
      {phone ? (
        <View style={styles.buttons}>
          <Pressable
            style={[styles.btn, { backgroundColor: '#25D366' }]}
            onPress={() => Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`)}
            accessibilityRole="button"
            accessibilityLabel="Send by WhatsApp"
          >
            <Ionicons name="logo-whatsapp" size={18} color={colors.black} />
            <Text style={[styles.btnText, { color: colors.black }]}>WhatsApp</Text>
          </Pressable>
          <Pressable
            style={[styles.btn, { backgroundColor: colors.black }]}
            onPress={() => Linking.openURL(`sms:${phone}?body=${encodeURIComponent(text)}`)}
            accessibilityRole="button"
            accessibilityLabel="Send by SMS"
          >
            <Ionicons name="chatbubble-ellipses" size={18} color={colors.white} />
            <Text style={[styles.btnText, { color: colors.white }]}>SMS</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.brandBg, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md, justifyContent: 'center' },
  digits: { flexDirection: 'row', gap: space.sm, justifyContent: 'center', marginBottom: space.md },
  digit: { width: 52, height: 60, borderRadius: radius.md, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  digitText: { fontFamily: fonts.bold, fontSize: 28, color: colors.text },
  center: { textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  btn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: radius.md },
  btnText: { fontFamily: fonts.semibold, fontSize: 15 },
});
