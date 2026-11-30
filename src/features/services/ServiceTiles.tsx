import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ART_BG, ServiceArt } from '@/components/ServiceArt';
import { useBooking, type Place } from '@/features/booking/store';
import { colors, fonts, radius, space } from '@/theme';
import { SERVICE_CARDS, type ServiceCard } from './catalog';

/** What tapping a service does: start a fresh booking for it and open the right first screen. */
export function useOpenService() {
  const start = useBooking((s) => s.start);
  return (id: ServiceCard['id'], preset?: { dropoff?: Place }) => {
    if (id === 'airport') {
      start('airport');
      router.push('/passenger/airport');
      return;
    }
    start(id, preset);
    router.push('/passenger/where-to');
  };
}

/** Square tile with a picture (home screen rows). */
export function ServiceTile({ id, width, onPress }: { id: ServiceCard['id']; width?: number; onPress: () => void }) {
  const c = SERVICE_CARDS[id];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={c.title} style={({ pressed }) => [styles.tile, width ? { width } : null, pressed && styles.pressed]}>
      <View style={[styles.artBox, { backgroundColor: ART_BG[c.art] }]}>
        <ServiceArt kind={c.art} width={width ? width - 26 : 84} />
      </View>
      <Text style={styles.tileTitle} numberOfLines={1}>{c.title}</Text>
      <Text style={styles.tileSub} numberOfLines={1}>{c.subtitle}</Text>
    </Pressable>
  );
}

/** Full-width row (Services tab). */
export function ServiceRow({ id, onPress }: { id: ServiceCard['id']; onPress: () => void }) {
  const c = SERVICE_CARDS[id];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={c.title} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={[styles.rowArt, { backgroundColor: ART_BG[c.art] }]}>
        <ServiceArt kind={c.art} width={72} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{c.title}</Text>
        <Text style={styles.rowSub}>{c.subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.secondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    backgroundColor: colors.white, borderRadius: radius.lg, padding: space.sm, borderWidth: 1, borderColor: colors.border,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  artBox: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, marginBottom: 6 },
  tileTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text, textAlign: 'center' },
  tileSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.secondary, textAlign: 'center' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white, borderRadius: radius.lg,
    padding: space.md, marginBottom: space.sm, borderWidth: 1, borderColor: colors.border,
  },
  rowArt: { width: 92, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: colors.secondary },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text, marginBottom: 2 },
});
