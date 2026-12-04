import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, ErrorMessage, Loading } from '@/components';
import { Map } from '@/components/Map';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMyLocation } from '@/features/location';
import { useMarket, useMyMarket } from '@/features/markets';
import { useSavedPlaces } from '@/features/places/saved';
import { useActiveRide, useScheduledRides } from '@/features/rides/hooks';
import { pickupLabel } from '@/features/rides/schedule';
import { useUnpaidFee } from '@/features/rides/useUnpaidFee';
import { GET_AROUND, MORE_SERVICES } from '@/features/services/catalog';
import { ServiceTile, useOpenService } from '@/features/services/ServiceTiles';
import { formatMoney } from '@/lib/format';
import { colors, fonts, radius, space, type } from '@/theme';
import { Announcements } from '@/features/announcements/Announcements';

// Map starts on central Nairobi until we know where the passenger is.
const NAIROBI = { lat: -1.2864, lng: 36.8172 };

export default function PassengerHome() {
  const { session, profile } = useAuth();
  const active = useActiveRide(session?.user.id, 'passenger');
  const loc = useMyLocation();
  const open = useOpenService();
  const unpaid = useUnpaidFee();
  const upcoming = useScheduledRides(session?.user.id);
  const feeMarket = useMarket(unpaid.data?.market_code);
  const myMarket = useMyMarket();
  const saved = useSavedPlaces();

  if (active.isLoading) return <Loading />;
  // Reopened the app mid-ride → straight back to the live trip.
  if (active.data) return <Redirect href={`/passenger/trip/${active.data.id}`} />;

  const firstName = profile?.full_name.split(' ')[0] ?? '';
  const home = saved.data?.find((p) => p.kind === 'home');
  const work = saved.data?.find((p) => p.kind === 'work');
  const others = saved.data?.filter((p) => p.kind === 'other') ?? [];
  // Bodas run in Kenya only.
  const getAround = GET_AROUND.filter((id) => id !== 'boda' || !myMarket || myMarket.country_iso === 'ke');

  return (
    <View style={{ flex: 1, backgroundColor: colors.ivory }}>
      <View style={styles.mapArea}>
        <Map center={loc.position ?? NAIROBI} showsUserLocation={loc.permission === 'granted'} followKey={loc.position ? 'me' : 'nbo'} />
      </View>
      <SafeAreaView style={styles.overlay} edges={['top']} pointerEvents="box-none">
        <View style={styles.greeting}>
          <Text style={styles.hello}>Hello{firstName ? `, ${firstName}` : ''} 👋</Text>
        </View>
      </SafeAreaView>

      <View style={styles.sheet}>
        <View style={styles.handle} />
        <ScrollView contentContainerStyle={styles.sheetInner} showsVerticalScrollIndicator={false}>
          <Pressable style={styles.whereTo} onPress={() => open('ride')} accessibilityRole="button" accessibilityLabel="Where to?">
            <View style={styles.pin}><Ionicons name="location" size={18} color={colors.onBrand} /></View>
            <Text style={styles.whereText}>Where to?</Text>
            <Ionicons name="search" size={20} color={colors.secondary} />
          </Pressable>
          <Announcements />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedRow}>
            <Pressable style={styles.addCircle} onPress={() => router.push('/passenger/place?kind=other')} accessibilityRole="button" accessibilityLabel="Add a saved place">
              <Ionicons name="add" size={22} color={colors.text} />
            </Pressable>
            <SavedChip icon="home-outline" title={home ? 'Home' : 'Add home'}
              onPress={() => (home ? open('ride', { dropoff: { lat: home.lat, lng: home.lng, address: home.address } }) : router.push('/passenger/place?kind=home'))}
              onLongPress={() => router.push('/passenger/place?kind=home')} />
            <SavedChip icon="briefcase-outline" title={work ? 'Work' : 'Add work'}
              onPress={() => (work ? open('ride', { dropoff: { lat: work.lat, lng: work.lng, address: work.address } }) : router.push('/passenger/place?kind=work'))}
              onLongPress={() => router.push('/passenger/place?kind=work')} />
            {others.map((p) => (
              <SavedChip key={p.id} icon="star-outline" title={p.label}
                onPress={() => open('ride', { dropoff: { lat: p.lat, lng: p.lng, address: p.address } })}
                onLongPress={() => router.push(`/passenger/place?kind=other&id=${p.id}`)} />
            ))}
          </ScrollView>

          {loc.permission !== 'granted' ? (
            <Card style={{ backgroundColor: colors.brandBg, borderColor: colors.brandBg }}>
              <Text style={type.h3}>Use your location for pickup?</Text>
              <Text style={[type.small, { marginVertical: space.sm }]}>
                Lift Me uses your location only to set your pickup point and show nearby drivers. You can also type your pickup instead.
              </Text>
              {loc.permission === 'denied' ? (
                <Text style={[type.small, { color: colors.text }]}>Location is off. You can turn it on in your phone settings, or type your pickup address.</Text>
              ) : (
                <Button title="Allow location" variant="dark" small onPress={loc.request} />
              )}
            </Card>
          ) : null}
          <ErrorMessage error={loc.error} />
          {unpaid.data ? (
            <Card style={{ borderColor: colors.error, borderWidth: 2 }}>
              <Text style={type.h3}>Unpaid cancellation fee</Text>
              <Text style={[type.small, { marginVertical: space.sm }]}>
                Please pay {formatMoney(unpaid.data.cancellation_fee, unpaid.data.currency, feeMarket?.currency_decimals)} for a ride you cancelled late, then you can book again.
              </Text>
              <Button title="Pay now" variant="dark" small onPress={() => router.push(`/passenger/ride/${unpaid.data!.id}`)} />
            </Card>
          ) : null}
          {upcoming.data?.length ? (
            <Card>
              <Text style={[type.label, { marginBottom: space.xs }]}>Booked rides</Text>
              {upcoming.data.map((r) => (
                <Pressable key={r.id} onPress={() => router.push(`/passenger/trip/${r.id}`)} style={styles.upcoming} accessibilityRole="button">
                  <Ionicons name="calendar-outline" size={20} color={colors.text} />
                  <View style={{ flex: 1 }}>
                    <Text style={type.h3}>{r.scheduled_for ? pickupLabel(r.scheduled_for) : ''}</Text>
                    <Text style={type.small} numberOfLines={1}>To {r.dropoff_address}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
                </Pressable>
              ))}
            </Card>
          ) : null}

          <View style={styles.sectionHead}>
            <Text style={styles.section}>Get around</Text>
            <Pressable onPress={() => router.push('/passenger/services')} hitSlop={8} accessibilityRole="link">
              <Text style={styles.seeAll}>See all</Text>
            </Pressable>
          </View>
          <View style={styles.tilesRow}>
            {getAround.map((id) => (
              <View key={id} style={{ flex: 1 }}>
                <ServiceTile id={id} onPress={() => open(id)} />
              </View>
            ))}
          </View>

          <Text style={[styles.section, { marginTop: space.lg }]}>More services</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.sm, paddingRight: space.lg }}>
            {MORE_SERVICES.map((id) => <ServiceTile key={id} id={id} width={128} onPress={() => open(id)} />)}
          </ScrollView>
        </ScrollView>
      </View>
    </View>
  );
}

function SavedChip({ icon, title, onPress, onLongPress }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; title: string; onPress: () => void; onLongPress?: () => void;
}) {
  return (
    <Pressable style={styles.chip} onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={title}>
      <Ionicons name={icon} size={18} color={colors.text} />
      <Text style={styles.chipText} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mapArea: { position: 'absolute', top: 0, left: 0, right: 0, bottom: '52%' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, padding: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center' },
  greeting: { backgroundColor: colors.black, alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.pill },
  hello: { fontFamily: fonts.semibold, fontSize: 15, color: colors.white },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, top: '42%', backgroundColor: colors.white,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8,
  },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, alignSelf: 'center', marginTop: 8, marginBottom: 4 },
  sheetInner: { padding: space.lg, paddingTop: space.sm, gap: space.sm, width: '100%', maxWidth: 640, alignSelf: 'center' },
  whereTo: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.ivory, borderRadius: radius.lg,
    paddingHorizontal: space.md, minHeight: 56, borderWidth: 1, borderColor: colors.border,
  },
  pin: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  whereText: { flex: 1, fontFamily: fonts.semibold, fontSize: 18, color: colors.text },
  savedRow: { gap: space.sm, paddingVertical: space.xs },
  addCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ivory, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.ivory, borderRadius: radius.md,
    paddingHorizontal: space.md, height: 44, borderWidth: 1, borderColor: colors.border, maxWidth: 180,
  },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text, flexShrink: 1 },
  upcoming: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md },
  section: { fontFamily: fonts.bold, fontSize: 19, color: colors.text },
  seeAll: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text, textDecorationLine: 'underline' },
  tilesRow: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
});
