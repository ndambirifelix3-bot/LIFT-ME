import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { COUNTRIES, type Country, searchCountries } from '@/lib/countries';
import { flagEmoji, formatPhoneInput, phonePlaceholder } from '@/lib/phone';
import { colors, fonts, radius, space } from '@/theme';

export type PhoneCountry = { dialCode: string; countryIso: string };

type Props = {
  /** Focus the box straight away (login screen). Default true. */
  autoFocus?: boolean;
  value: string;
  onChangeText: (v: string) => void;
  error?: string;
  /** The selected country code, e.g. '+254'. */
  country: PhoneCountry;
  /** Countries where Lift Me runs: shown first in the picker (every other country is listed below them). */
  countries?: PhoneCountry[];
  onChangeCountry?: (c: PhoneCountry) => void;
};

/** Phone number box with the country code in front; tap the code to switch country. */
export function PhoneInput({ value, onChangeText, error, country, countries = [], onChangeCountry, autoFocus = true }: Props) {
  const [open, setOpen] = useState(false);
  const canPick = !!onChangeCountry;

  return (
    <View style={{ marginBottom: space.lg }}>
      <Text style={styles.label}>Phone number</Text>
      <View style={[styles.row, !!error && { borderColor: colors.error }]}>
        <Pressable
          onPress={() => canPick && setOpen((o) => !o)}
          disabled={!canPick}
          style={styles.prefix}
          accessibilityRole={canPick ? 'button' : undefined}
          accessibilityLabel={canPick ? `Country code ${country.dialCode}. Tap to change` : `Country code ${country.dialCode}`}
        >
          <Text style={styles.flag}>{flagEmoji(country.countryIso)}</Text>
          <Text style={styles.code}>{country.dialCode}</Text>
          {canPick ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.secondary} /> : null}
        </Pressable>
        <TextInput
          value={value}
          onChangeText={(t) => onChangeText(formatPhoneInput(t, country.dialCode))}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          placeholder={phonePlaceholder(country.dialCode)}
          placeholderTextColor={colors.secondary}
          maxLength={18}
          style={styles.input}
          accessibilityLabel="Phone number"
          autoFocus={autoFocus}
        />
      </View>
      {canPick ? (
        <CountryPicker
          visible={open}
          pinned={countries}
          selected={country.countryIso.toLowerCase()}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            onChangeCountry?.({ dialCode: c.dialCode, countryIso: c.countryIso });
            setOpen(false);
          }}
        />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const DEFAULT_PINNED: PhoneCountry[] = [{ dialCode: '+254', countryIso: 'ke' }, { dialCode: '+1', countryIso: 'us' }];

/** Full-screen list of every country (flag, name, code) with search; Lift Me's countries first. */
function CountryPicker({ visible, pinned, selected, onClose, onPick }: {
  visible: boolean; pinned: PhoneCountry[]; selected: string; onClose: () => void; onPick: (c: Country) => void;
}) {
  const [query, setQuery] = useState('');
  const rows = useMemo(() => {
    // Where Lift Me runs; Kenya and the USA if the list from the server hasn't arrived.
    const lift = pinned.length ? pinned : DEFAULT_PINNED;
    const top = lift.map((p) => COUNTRIES.find((c) => c.countryIso === p.countryIso.toLowerCase())).filter((c): c is Country => !!c);
    const found = searchCountries(query);
    // While searching: just the matches. Otherwise: Lift Me's countries, then everyone A–Z.
    return query.trim() ? found : [...top.map((c) => ({ ...c, key: `top-${c.countryIso}` })), ...found.map((c) => ({ ...c, key: c.countryIso }))];
  }, [pinned, query]);
  const pinnedCount = (pinned.length ? pinned : DEFAULT_PINNED).length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.searchRow}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </Pressable>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search country or code"
            placeholderTextColor={colors.secondary}
            style={styles.search}
            autoFocus
            accessibilityLabel="Search country or code"
          />
        </View>
        <FlatList
          data={rows}
          keyExtractor={(c) => ('key' in c ? (c as { key: string }).key : c.countryIso)}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={20}
          renderItem={({ item, index }) => (
            <>
              {!query.trim() && index === pinnedCount ? <Text style={styles.groupTitle}>All countries</Text> : null}
              {!query.trim() && index === 0 ? <Text style={styles.groupTitle}>Where Lift Me runs</Text> : null}
              <Pressable
                onPress={() => onPick(item)}
                style={({ pressed }) => [styles.countryRow, item.countryIso === selected && styles.optionOn, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel={`${item.name} ${item.dialCode}`}
              >
                <Text style={styles.bigFlag}>{flagEmoji(item.countryIso)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.countryName}>{item.name}</Text>
                  <Text style={styles.countryCode}>{item.dialCode}</Text>
                </View>
                {item.countryIso === selected ? <Ionicons name="checkmark" size={20} color={colors.text} /> : null}
              </Pressable>
            </>
          )}
          ListEmptyComponent={<Text style={[styles.countryCode, { padding: space.lg }]}>No country found.</Text>}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.white, width: '100%', maxWidth: 640, alignSelf: 'center' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  search: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 48, fontFamily: fonts.medium, fontSize: 17, color: colors.text },
  groupTitle: { fontFamily: fonts.semibold, fontSize: 12, color: colors.secondary, textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
  countryRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10 },
  bigFlag: { fontSize: 30 },
  countryName: { fontFamily: fonts.medium, fontSize: 16, color: colors.text },
  countryCode: { fontFamily: fonts.regular, fontSize: 14, color: colors.secondary },
  label: { fontFamily: fonts.medium, fontSize: 13, color: colors.secondary, marginBottom: 6 },
  row: { flexDirection: 'row', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.white, overflow: 'hidden' },
  prefix: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, paddingHorizontal: 12, borderRightWidth: 1, borderRightColor: colors.border, gap: 6 },
  flag: { fontSize: 18 },
  code: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  input: { flex: 1, minWidth: 0, outlineWidth: 0, minHeight: 52, paddingHorizontal: 14, fontFamily: fonts.medium, fontSize: 18, color: colors.text, letterSpacing: 0.5 },
  optionOn: { backgroundColor: colors.brandBg },
  error: { color: colors.error, fontFamily: fonts.regular, fontSize: 13, marginTop: 4 },
});
