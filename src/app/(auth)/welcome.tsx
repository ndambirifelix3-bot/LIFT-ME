import { Link, Redirect, router } from 'expo-router';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Logo } from '@/components';
import { homeForProfile, useAuth } from '@/features/auth/AuthProvider';
import { InstallApp } from '@/features/pwa/InstallApp';
import { SiteLinks } from '@/features/pwa/SiteLinks';
import { colors, fonts, space } from '@/theme';

export default function Welcome() {
  const { session, profile } = useAuth();
  // Shrinks on very narrow screens (or when someone zooms the page in to read it).
  const logoWidth = Math.min(280, useWindowDimensions().width - 64);
  if (session && profile) return <Redirect href={homeForProfile(profile)} />;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <Logo width={logoWidth} />
        <Text style={styles.copy}>Safe, reliable rides in your city. Book in seconds and track your driver live.</Text>
      </View>
      <View style={styles.bottom}>
        <Button title="Sign up" onPress={() => router.push({ pathname: '/email', params: { mode: 'signup' } })} />
        <Button title="Log in" variant="outlineLight" onPress={() => router.push({ pathname: '/email', params: { mode: 'login' } })} />
        <InstallApp tone="dark" />
        <Text style={styles.legal}>
          By continuing you agree to the Lift Me <Link href="/terms" style={styles.legalLink}>Terms of Use</Link> and{' '}
          <Link href="/privacy" style={styles.legalLink}>Privacy Policy</Link>.
        </Text>
        <SiteLinks />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.black, padding: space.xl, justifyContent: 'space-between' },
  top: { flex: 1, justifyContent: 'center', alignItems: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  copy: { fontFamily: fonts.regular, fontSize: 16, color: colors.ivory, marginTop: space.xl, lineHeight: 23, opacity: 0.85, textAlign: 'center' },
  bottom: { gap: space.md, maxWidth: 480, width: '100%', alignSelf: 'center' },
  legal: { fontFamily: fonts.regular, fontSize: 12, color: colors.ivory, opacity: 0.75, textAlign: 'center', lineHeight: 18 },
  legalLink: { textDecorationLine: 'underline', fontFamily: fonts.semibold },
});
