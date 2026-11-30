import { router } from 'expo-router';
import { DeveloperCredit } from '@/components/DeveloperCredit';
import { Header, ListItem, Screen, SectionTitle } from '@/components';
import { AccountBasics } from '@/features/auth/AccountActions';
import { useAuth } from '@/features/auth/AuthProvider';
import { marketForPhone, useMarkets } from '@/features/markets';
import { cardLabel, useSavedCard } from '@/features/payments/cards';

export default function PassengerAccount() {
  const { profile } = useAuth();
  const markets = useMarkets().data ?? [];
  // Card payments: shown when a market offers them, unless the passenger's phone is from a market without cards.
  const home = marketForPhone(markets, profile?.phone);
  const cardsOffered = home ? home.payment_methods.includes('card') : markets.some((m) => m.is_active && m.payment_methods.includes('card'));
  const card = useSavedCard();
  return (
    <Screen>
      <Header title="Profile" />
      <AccountBasics />
      {cardsOffered ? (
        <>
          <SectionTitle>Payment</SectionTitle>
          <ListItem
            icon="card-outline"
            title={card.data ? cardLabel(card.data.brand, card.data.last4) : 'Add a card'}
            subtitle={card.data ? 'Charged automatically when you pay by card' : 'Pay for trips by card (USA)'}
            onPress={() => router.push('/passenger/payment')}
          />
        </>
      ) : null}
      <ListItem icon="bookmark-outline" title="Saved places" subtitle="Home, work and favourites" onPress={() => router.push('/passenger/places')} />
      <SectionTitle>Share</SectionTitle>
      <ListItem icon="gift-outline" title="Invite friends" subtitle="Give friends a discount, get one when they ride" onPress={() => router.push('/passenger/invite')} />
      <SectionTitle>Support</SectionTitle>
      <ListItem icon="help-buoy-outline" title="Help & safety" subtitle="Report a problem, emergency numbers" onPress={() => router.push('/passenger/help')} />
      <DeveloperCredit />
    </Screen>
  );
}
