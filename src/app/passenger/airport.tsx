import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ErrorMessage, Header, Loading, Screen, SectionTitle } from '@/components';
import { ART_BG, ServiceArt } from '@/components/ServiceArt';
import { useBooking } from '@/features/booking/store';
import { useMyMarket } from '@/features/markets';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';

/** Airport cab, step 1: to or from the airport, and which airport. */
export default function AirportPicker() {
  const market = useMyMarket();
  const start = useBooking((s) => s.start);
  const [direction, setDirection] = useState<'to' | 'from'>('to');
  const airports = useQuery({
    queryKey: ['airports'],
    staleTime: 60 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('airports').select('*').eq('is_active', true).order('sort_order');
      if (error) throw error;
      return data;
    },
  });
  const list = (airports.data ?? []).filter((a) => !market || a.market_code === market.code);

  const choose = (a: { code: string; name: string; lat: number; lng: number }) => {
    const place = { lat: a.lat, lng: a.lng, address: a.name };
    const airport = { code: a.code, name: a.name, direction };
    start('airport', direction === 'to' ? { dropoff: place, airport } : { pickup: place, airport });
    router.push('/passenger/where-to');
  };

  return (
    <Screen>
      <Header title="Airport cab" subtitle="Room for your luggage, and your driver knows the airport." back />
      <View style={[styles.hero, { backgroundColor: ART_BG.airport }]}><ServiceArt kind="airport" width={180} /></View>
      <View style={styles.segment}>
        {([['to', 'To the airport'], ['from', 'From the airport']] as const).map(([k, label]) => (
          <Pressable key={k} onPress={() => setDirection(k)} style={[styles.segBtn, direction === k && styles.segOn]} accessibilityRole="radio" accessibilityState={{ checked: direction === k }}>
            <Ionicons name={k === 'to' ? 'airplane' : 'airplane-outline'} size={16} color={direction === k ? colors.white : colors.text} />
            <Text style={[styles.segText, direction === k && { color: colors.white }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <SectionTitle>Which airport?</SectionTitle>
      {airports.isLoading ? <Loading /> : null}
      <ErrorMessage error={airports.error} onRetry={() => airports.refetch()} />
      {list.map((a) => (
        <Pressable key={a.code} onPress={() => choose(a)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={a.name}>
          <View style={styles.code}><Text style={styles.codeText}>{a.code}</Text></View>
          <Text style={[type.h3, { flex: 1 }]}>{a.name}</Text>
          <Ionicons name="chevron-forward" size={20} color={colors.secondary} />
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, alignItems: 'center', paddingVertical: space.md, marginBottom: space.lg },
  segment: { flexDirection: 'row', backgroundColor: colors.white, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, padding: 3 },
  segBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm, borderRadius: radius.pill },
  segOn: { backgroundColor: colors.black },
  segText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white, borderRadius: radius.lg,
    padding: space.md, marginBottom: space.sm, borderWidth: 1, borderColor: colors.border,
  },
  code: { backgroundColor: '#E4EDFF', borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 6 },
  codeText: { fontFamily: fonts.bold, fontSize: 14, color: '#2F64D6' },
});
