import { Linking, StyleSheet, Text } from 'react-native';
import { colors, fonts } from '@/theme';

/**
 * Who built Lift Me. Change it here only (the website's search-engine details in public/index.html
 * name the developer too). Add `url` (e.g. a portfolio site) to make the name a link.
 */
export const DEVELOPER: { name: string; url: string | null } = { name: 'Felix Ndambiri', url: null };

/** "Designed & developed by Felix Ndambiri", small and quiet, at the bottom of a screen. */
export function DeveloperCredit({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const color = tone === 'dark' ? colors.ivory : colors.secondary;
  return (
    <Text style={[styles.text, { color }]}>
      Designed & developed by{' '}
      {DEVELOPER.url ? (
        <Text style={[styles.name, styles.link, { color }]} onPress={() => Linking.openURL(DEVELOPER.url!)} accessibilityRole="link">
          {DEVELOPER.name}
        </Text>
      ) : (
        <Text style={[styles.name, { color }]}>{DEVELOPER.name}</Text>
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { fontFamily: fonts.regular, fontSize: 12, textAlign: 'center', opacity: 0.8, marginTop: 8 },
  name: { fontFamily: fonts.semibold },
  link: { textDecorationLine: 'underline' },
});
