import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Header, ListItem, Screen, SectionTitle } from '@/components';
import { useMyMarket } from '@/features/markets';
import { cardLabel, useSavedCard } from '@/features/payments/cards';
import { useReferral } from '@/features/referrals/useReferral';
import { formatMoney } from '@/lib/format';
import { colors, fonts, radius, space, type } from '@/theme';

/** How the passenger pays, plus promotions and rewards. */
export default function WalletTab() {
  const market = useMyMarket();
  const methods = market?.payment_methods ?? ['cash'];
  const card = useSavedCard();
  const ref = useReferral();
  const rewards = ref.data?.rewards ?? [];

  return (
    <Screen onRefresh={() => { card.refetch(); ref.refetch(); }} refreshing={card.isRefetching || ref.isRefetching}>
      <Header title="Wallet" subtitle="How you pay, and your rewards." />

      <SectionTitle>Ways to pay</SectionTitle>
      {methods.includes('mpesa') ? (
        <Method icon="phone-portrait-outline" tint="#E3F6EC" title="M-Pesa" text="You get an M-Pesa prompt on your phone at the end of each trip." />
      ) : null}
      {methods.includes('card') ? (
        <ListItem
          icon="card-outline"
          title={card.data ? cardLabel(card.data.brand, card.data.last4) : 'Add a card'}
          subtitle={card.data ? 'Charged automatically at the end of the trip. Tap to change.' : 'Pay automatically at the end of each trip'}
          onPress={() => router.push('/passenger/payment')}
        />
      ) : null}
      {methods.includes('cash') ? (
        <Method
          icon="cash-outline"
          tint="#FFE6F1"
          title={market?.currency === 'KES' && !methods.includes('mpesa') ? 'Cash or M-Pesa to the driver' : 'Cash'}
          text={market?.currency === 'KES' && !methods.includes('mpesa')
            ? 'Pay your driver at the end of the trip, in cash or by M-Pesa straight to their phone.'
            : 'Pay your driver at the end of the trip.'}
        />
      ) : null}
      <Text style={[type.small, { marginBottom: space.md }]}>You choose how to pay each time you book.</Text>

      <SectionTitle>Promotions</SectionTitle>
      {rewards.length ? (
        rewards.map((w) => {
          const m = ref.data?.markets.find((x) => x.code === w.market_code);
          return (
            <Card key={w.code} style={styles.reward}>
              <Ionicons name="gift" size={26} color={colors.black} />
              <View style={{ flex: 1 }}>
                <Text style={type.h3}>{w.percent_off}% off your next ride</Text>
                <Text style={type.small}>
                  Code {w.code}{w.max_discount && m ? ` · up to ${formatMoney(w.max_discount, m.currency, m.currency_decimals)}` : ''}. Offered when you choose your ride.
                </Text>
              </View>
            </Card>
          );
        })
      ) : (
        <Text style={[type.small, { marginBottom: space.sm }]}>No rewards yet. Have a promo code? Enter it when you choose your ride.</Text>
      )}
      <ListItem icon="gift-outline" title="Invite friends" subtitle="Give friends a discount, get one when they ride" onPress={() => router.push('/passenger/invite')} />
    </Screen>
  );
}

function Method({ icon, tint, title, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; tint: string; title: string; text: string }) {
  return (
    <View style={styles.method}>
      <View style={[styles.methodIcon, { backgroundColor: tint }]}><Ionicons name={icon} size={22} color={colors.black} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.methodTitle}>{title}</Text>
        <Text style={type.small}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  method: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.white, borderRadius: radius.lg,
    padding: space.md, marginBottom: space.sm, borderWidth: 1, borderColor: colors.border,
  },
  methodIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  methodTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  reward: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.brandBg, borderColor: colors.brandBg },
});
