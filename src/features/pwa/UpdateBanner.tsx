import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, space } from '@/theme';
import { applyUpdate, useUpdateReady } from './updates';

const LATER_MINUTES = 30;

/**
 * Website only: a pop-up when a new version of Lift Me has been published.
 * "Update now" reloads straight into the new version (still logged in); "Later" hides it for 30 minutes.
 */
export function UpdateBanner() {
  const ready = useUpdateReady();
  const [snoozed, setSnoozed] = useState(false);
  const [updating, setUpdating] = useState(false);
  if (!ready || snoozed) return null;

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card} accessibilityRole="alert">
        <View style={styles.icon}>
          <Ionicons name="sparkles" size={30} color={colors.onBrand} />
        </View>
        <Text style={styles.title}>Update available</Text>
        <Text style={styles.text}>
          A new version of Lift Me is ready with the latest features and fixes. It only takes a moment, and you stay logged in.
        </Text>
        <Pressable
          onPress={() => {
            setUpdating(true);
            applyUpdate();
          }}
          disabled={updating}
          style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel="Update now"
        >
          {updating ? <ActivityIndicator color={colors.onBrand} /> : <Text style={styles.primaryText}>Update now</Text>}
        </Pressable>
        {!updating ? (
          <Pressable
            onPress={() => {
              setSnoozed(true);
              // Show it again once the time is up.
              setTimeout(() => setSnoozed(false), LATER_MINUTES * 60_000);
            }}
            style={styles.later}
            accessibilityRole="button"
            accessibilityLabel="Later"
          >
            <Text style={styles.laterText}>Later</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000,
    backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: space.xl,
  },
  card: {
    width: '100%', maxWidth: 380, backgroundColor: colors.white, borderRadius: radius.lg, padding: space.xl, alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 12,
  },
  icon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  title: { fontFamily: fonts.bold, fontSize: 22, color: colors.text, marginBottom: space.sm },
  text: { fontFamily: fonts.regular, fontSize: 15, color: colors.secondary, textAlign: 'center', lineHeight: 21, marginBottom: space.lg },
  primary: { alignSelf: 'stretch', minHeight: 52, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.onBrand },
  later: { marginTop: space.sm, paddingVertical: space.sm, paddingHorizontal: space.lg },
  laterText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.secondary },
});
