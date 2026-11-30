import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Input, SectionTitle } from '@/components';
import type { AirportTrip } from '@/features/booking/store';
import { colors, fonts, radius, space, type } from '@/theme';
import type { ServiceKey } from './catalog';
import type { DetailsDraft } from './details';

type Props = { service: ServiceKey; value: DetailsDraft; onChange: (v: DetailsDraft) => void; airport: AirportTrip | null; seats: number };

/** The extra questions each service needs (shown on the "Choose" screen, above payment). */
export function DetailsForm({ service, value, onChange, airport, seats }: Props) {
  const set = (k: string) => (v: string) => onChange({ ...value, [k]: v });
  if (service === 'delivery') {
    return (
      <>
        <SectionTitle>Package details</SectionTitle>
        <Input label="Receiver’s name" value={value.receiver_name ?? ''} onChangeText={set('receiver_name')} maxLength={80} autoComplete="off" />
        <Input label="Receiver’s phone" value={value.receiver_phone ?? ''} onChangeText={set('receiver_phone')} keyboardType="phone-pad" maxLength={20} />
        <Input label="What are you sending?" value={value.item ?? ''} onChangeText={set('item')} placeholder="e.g. Documents, a small box, shoes" maxLength={120} />
        <Input label="Note for the driver (optional)" value={value.notes ?? ''} onChangeText={set('notes')} placeholder="e.g. Fragile, call on arrival" maxLength={200} />
        <Text style={[type.small, styles.hint]}>No cash, valuables, alcohol or anything illegal. The driver may check the package.</Text>
      </>
    );
  }
  if (service === 'airport') {
    const bags = Number(value.luggage ?? 0);
    return (
      <>
        <SectionTitle>{airport?.direction === 'from' ? 'Your arrival' : 'Your flight'}</SectionTitle>
        <Input label={`Flight number (optional)${airport ? ` · ${airport.code}` : ''}`} value={value.flight ?? ''} onChangeText={(v) => set('flight')(v.toUpperCase())} placeholder="e.g. KQ 101" maxLength={10} autoCapitalize="characters" />
        <Text style={[type.label, { marginBottom: space.sm }]}>Bags</Text>
        <View style={styles.chips}>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <Pressable key={n} onPress={() => set('luggage')(String(n))} style={[styles.chip, bags === n && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: bags === n }}>
              <Text style={styles.chipText}>{n === 6 ? '6+' : n}</Text>
            </Pressable>
          ))}
        </View>
        <Input label="Note for the driver (optional)" value={value.notes ?? ''} onChangeText={set('notes')} placeholder={airport?.direction === 'from' ? 'e.g. Meet me at Arrivals, Terminal 1A' : 'e.g. Terminal 1A'} maxLength={200} />
      </>
    );
  }
  if (service === 'towing') {
    return (
      <>
        <SectionTitle>The car to tow</SectionTitle>
        <Input label="Car (make and model)" value={value.vehicle ?? ''} onChangeText={set('vehicle')} placeholder="e.g. Toyota Probox" maxLength={80} />
        <Input label="Number plate (optional)" value={value.plate ?? ''} onChangeText={(v) => set('plate')(v.toUpperCase())} maxLength={15} autoCapitalize="characters" />
        <Input label="What happened?" value={value.problem ?? ''} onChangeText={set('problem')} placeholder="e.g. Engine won’t start, flat tyre, accident" maxLength={200} />
        <Text style={[type.small, styles.hint]}>If anyone is hurt, call emergency services first.</Text>
      </>
    );
  }
  if (service === 'group') {
    return (
      <>
        <SectionTitle>Your group</SectionTitle>
        <Input label={`How many people? (up to ${seats})`} value={value.passengers ?? ''} onChangeText={(v) => set('passengers')(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={2} />
        <Input label="Note for the driver (optional)" value={value.notes ?? ''} onChangeText={set('notes')} placeholder="e.g. Wedding guests, luggage in the back" maxLength={200} />
      </>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  hint: { marginTop: -space.sm, marginBottom: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  chip: { minWidth: 44, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipOn: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.brandBg },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
});
