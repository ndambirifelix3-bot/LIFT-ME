import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ServiceArt } from '@/components/ServiceArt';
import { useMyMarket } from '@/features/markets';
import { GET_AROUND, MORE_SERVICES } from '@/features/services/catalog';
import { ServiceRow, useOpenService } from '@/features/services/ServiceTiles';
import { colors, fonts, radius, space } from '@/theme';

/** Every Lift Me service in one list. */
export default function ServicesTab() {
  const open = useOpenService();
  const market = useMyMarket();
  const ids = [...GET_AROUND, ...MORE_SERVICES].filter((id) => id !== 'boda' || !market || market.country_iso === 'ke');
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ivory }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.inner}>
        <Text style={styles.title}>Services</Text>
        <View style={styles.banner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerTitle}>One app, every trip</Text>
            <Text style={styles.bannerText}>Rides, parcels, airport runs, towing and group trips. Pick a service and we’ll handle the rest.</Text>
          </View>
          <View style={styles.bannerArt}><ServiceArt kind="car" width={96} /></View>
        </View>
        {ids.map((id) => <ServiceRow key={id} id={id} onPress={() => open(id)} />)}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  inner: { padding: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontFamily: fonts.bold, fontSize: 26, color: colors.text, marginBottom: space.md },
  banner: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.black, borderRadius: radius.lg,
    padding: space.lg, marginBottom: space.lg, overflow: 'hidden',
  },
  bannerTitle: { fontFamily: fonts.bold, fontSize: 20, color: colors.brandOnDark, marginBottom: 4 },
  bannerText: { fontFamily: fonts.regular, fontSize: 14, color: '#E6E6E6', lineHeight: 20 },
  bannerArt: { backgroundColor: colors.brandBg, borderRadius: radius.md, padding: 6 },
});
