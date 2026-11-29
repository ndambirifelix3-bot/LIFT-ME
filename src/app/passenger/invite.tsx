import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Platform, Share, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Header, Loading, Notice, Row, Screen, SectionTitle } from '@/components';
import { useReferral, type Referral } from '@/features/referrals/useReferral';
import { formatMoney } from '@/lib/format';
import { colors, fonts, radius, space, type } from '@/theme';

/** Passenger: share your invite code; see friends who rode and your thank-you rewards. */
export default function InviteFriends() {
  const ref = useReferral();
  const [copied, setCopied] = useState(false);
  if (ref.isLoading) return <Loading />;
  const r = ref.data;

  const share = async () => {
    if (!r) return;
    const base = Platform.OS === 'web' ? window.location.origin : (process.env.EXPO_PUBLIC_WEB_URL ?? 'https://rideliftme.com');
    const message = `Get a discount on your first Lift Me ride with my code ${r.code}. Book at ${base}`;
    if (Platform.OS === 'web') {
      if (navigator.share) {
        await navigator.share({ text: message }).catch(() => undefined);
        return;
      }
      await navigator.clipboard?.writeText(message);
      setCopied(true);
    } else {
      await Share.share({ message });
    }
  };

  return (
    <Screen onRefresh={() => ref.refetch()} refreshing={ref.isRefetching}>
      <Header title="Invite friends" subtitle="Share Lift Me, both of you save." back />
      <ErrorMessage error={ref.error} onRetry={() => ref.refetch()} />
      {r ? (
        <>
          {!r.markets.length ? <Notice text="Invite rewards aren't running right now. Your code will work as soon as they start." /> : null}
          <Card style={{ alignItems: 'center' }}>
            <Text style={type.small}>Your invite code</Text>
            <Text style={styles.code} selectable accessibilityLabel={`Your invite code is ${r.code.split('').join(' ')}`}>{r.code}</Text>
            <Button title="Share my code" onPress={share} style={{ alignSelf: 'stretch' }} />
            {copied ? <Text style={[type.small, { marginTop: space.sm }]}>Copied. Paste it in a message to a friend.</Text> : null}
          </Card>

          {r.markets.length ? (
            <>
              <SectionTitle>How it works</SectionTitle>
              <Card>
                {r.markets.map((m) => <HowItWorks key={m.code} m={m} />)}
              </Card>
            </>
          ) : null}

          <SectionTitle>Your invites</SectionTitle>
          <Card>
            <Row label="Friends who took their first ride" value={String(r.friends_rode)} />
          </Card>

          {r.rewards.length ? (
            <>
              <SectionTitle>Your rewards</SectionTitle>
              {r.rewards.map((w) => {
                const m = r.markets.find((x) => x.code === w.market_code);
                return (
                  <Card key={w.code}>
                    <View style={styles.reward}>
                      <Ionicons name="gift-outline" size={26} color={colors.text} />
                      <View style={{ flex: 1 }}>
                        <Text style={type.h3}>{w.code}</Text>
                        <Text style={type.small}>
                          {w.percent_off}% off your next ride{w.max_discount && m ? ` (up to ${formatMoney(w.max_discount, m.currency, m.currency_decimals)})` : ''}
                          {w.ends_at ? ` · until ${new Date(w.ends_at).toLocaleDateString()}` : ''}. It’s offered when you choose your ride.
                        </Text>
                      </View>
                    </View>
                  </Card>
                );
              })}
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function HowItWorks({ m }: { m: Referral['markets'][number] }) {
  const money = (n: number | null) => (n ? ` (up to ${formatMoney(n, m.currency, m.currency_decimals)})` : '');
  return (
    <View style={{ marginBottom: space.sm }}>
      <Text style={type.label}>{m.name}</Text>
      <Text style={type.body}>1. Your friend enters your code when booking their first ride and gets {m.friend_percent}% off{money(m.friend_max)}.</Text>
      {m.reward_percent ? (
        <Text style={type.body}>2. When they finish that ride, you get {m.reward_percent}% off your next ride{money(m.reward_max)}.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  code: {
    fontFamily: fonts.bold, fontSize: 30, letterSpacing: 2, color: colors.text, marginVertical: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: colors.brandBg,
  },
  reward: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
