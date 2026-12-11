import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Header, Input, Notice, Row, Screen, SectionTitle } from '@/components';
import { useBooking } from '@/features/booking/store';
import { useMarket } from '@/features/markets';
import { cardLabel, useSavedCard } from '@/features/payments/cards';
import { useReferral } from '@/features/referrals/useReferral';
import { RideTypeIcon } from '@/features/rides/rideTypes';
import { SchedulePicker } from '@/features/rides/SchedulePicker';
import { pickupLabel, scheduleDays, timeSlots } from '@/features/rides/schedule';
import { SERVICE_CARDS } from '@/features/services/catalog';
import { DetailsForm } from '@/features/services/DetailsForm';
import { detailsPayload, detailsProblem, type DetailsDraft } from '@/features/services/details';
import type { Ride } from '@/features/rides/types';
import { formatCountdown, formatDistance, formatDuration, formatMoney, secondsUntil } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { goBack } from '@/lib/nav';
import { colors, fonts, radius, space, type } from '@/theme';

type Method = Ride['payment_method'];

const METHOD_LABEL: Record<Method, { label: string; icon: 'cash-outline' | 'phone-portrait-outline' | 'card-outline'; hint: string }> = {
  mpesa: { label: 'M-Pesa', icon: 'phone-portrait-outline', hint: 'You will get an M-Pesa prompt on your phone at the end of the trip.' },
  cash: { label: 'Cash', icon: 'cash-outline', hint: 'Pay your driver in cash at the end of the trip.' },
  card: { label: 'Card', icon: 'card-outline', hint: 'Add a card to pay automatically at the end of the trip.' },
};

export default function RideOptions() {
  const { quote, pickup, dropoff, pickupNote, reset, card, airport } = useBooking();
  const svc = SERVICE_CARDS[card];
  // Only this service's vehicles (Boda card: bodas only).
  const options = (quote?.options ?? []).filter(
    (o) => (o.service ?? 'ride') === svc.service && (card !== 'boda' || o.vehicle_kind === 'motorcycle'),
  );
  const [rideType, setRideType] = useState<string | null>(options[0]?.ride_type ?? null);
  const [details, setDetails] = useState<DetailsDraft>(() =>
    svc.service === 'airport' ? { luggage: '1' }
    : svc.service === 'food' && pickup ? { place_name: pickup.address.split(',')[0].trim().slice(0, 80) }
    : ({} as DetailsDraft));
  const market = useMarket(quote?.market_code);
  // Only the payment methods this city offers, in the order the market lists them.
  const methods = (market?.payment_methods ?? ['cash']) as Method[];
  const savedCard = useSavedCard();
  const [picked, setPicked] = useState<Method | null>(null);
  // A passenger with a saved card pays by card unless they pick something else.
  const preferred: Method = savedCard.data && methods.includes('card') ? 'card' : methods[0];
  const method: Method = picked && methods.includes(picked) ? picked : preferred;
  const needsCard = method === 'card' && !savedCard.data;
  const [left, setLeft] = useState(secondsUntil(quote?.expires_at));
  // null = ride now; a time = book for later.
  const [pickupAt, setPickupAt] = useState<Date | null>(() => {
    if (card !== 'later') return null;
    const now = new Date();
    return timeSlots(scheduleDays(now)[0], now)[0] ?? null;
  });
  // Promo code: checked by the server against this quote; the discount shows on each ride type.
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoText, setPromoText] = useState('');
  const promo = useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await supabase.rpc('preview_promo', { p_quote_id: quote!.id, p_code: code });
      if (error) throw error;
      return data as unknown as { code: string; description: string; options: { ride_type: string; discount: number }[] };
    },
  });
  const applied = promo.data && !promo.isPending ? promo.data : null;
  // A thank-you reward for this country, ready to use with one tap.
  const reward = useReferral().data?.rewards.find((w) => w.market_code === quote?.market_code);
  const discountFor = (rt: string) => applied?.options.find((o) => o.ride_type === rt)?.discount ?? 0;

  useEffect(() => {
    const t = setInterval(() => setLeft(secondsUntil(quote?.expires_at)), 1000);
    return () => clearInterval(t);
  }, [quote?.expires_at]);

  const request = useMutation({
    mutationFn: async () => {
      // The server re-reads the saved quote: the price comes from the database, not from this screen.
      const { data, error } = await supabase.rpc('request_ride', {
        p_quote_id: quote!.id,
        p_ride_type: rideType!,
        p_payment_method: method,
        p_promo_code: applied?.code,
        p_scheduled_for: pickupAt?.toISOString(),
        p_details: (detailsPayload(svc.service, details, airport) ?? undefined) as never,
      });
      if (error) throw error;
      return data as unknown as Ride;
    },
    onSuccess: (ride) => {
      reset();
      if (router.canDismiss()) router.dismissAll();
      router.replace(`/passenger/trip/${ride.id}`);
    },
  });

  if (!quote || !pickup || !dropoff) return <Redirect href="/passenger" />;
  const expired = left <= 0;
  const selected = options.find((o) => o.ride_type === rideType);
  const problem = detailsProblem(svc.service, details, selected?.seats ?? 0);

  return (
    <Screen
      footer={
        expired ? (
          <Button title="Price expired — get a new price" variant="dark" onPress={() => goBack('/passenger/where-to')} />
        ) : needsCard ? (
          <Button title="Add a card" onPress={() => router.push('/passenger/payment?from=options')} loading={savedCard.isLoading} />
        ) : (
          <Button
            title={problem || (pickupAt ? `Book for ${pickupLabel(pickupAt)}` : `Request ${selected?.display_name ?? 'ride'}`)}
            onPress={() => request.mutate()}
            loading={request.isPending}
            disabled={!rideType || !!problem}
          />
        )
      }
    >
      <Header title={svc.service === 'ride' ? 'Choose your ride' : svc.title} subtitle={`${formatDistance(quote.distance_m, market?.distance_unit)} · about ${formatDuration(quote.duration_s)}`} back />
      <Card>
        <Row label={svc.service === 'food' ? 'Collect from' : svc.service === 'delivery' ? 'Pick up' : svc.service === 'towing' ? 'Car is at' : 'From'} value={pickup.address} />
        {pickupNote ? <Row label="Note" value={pickupNote} /> : null}
        <Row label={svc.service === 'delivery' || svc.service === 'food' ? 'Deliver to' : 'To'} value={dropoff.address} />
      </Card>

      <SectionTitle>When</SectionTitle>
      <SchedulePicker value={pickupAt} onChange={setPickupAt} />
      <View style={{ height: space.md }} />

      {!pickupAt && options.some((o) => (o.surge ?? 1) > 1) ? (
        <Notice
          tone="brand"
          text="Busy time: prices are a bit higher right now because many people nearby are asking for rides. Booking for later uses the normal price."
        />
      ) : null}
      {!options.length ? (
        <Notice tone="error" text={`${svc.title} isn’t available in this area yet. Try another service.`} />
      ) : null}
      {options.map((o) => {
        const selected = o.ride_type === rideType;
        // Booked for later: the normal price (busy-time pricing only applies to rides now).
        const surge = pickupAt ? 1 : (o.surge ?? 1);
        const fare = pickupAt ? (o.base_fare ?? o.fare) : o.fare;
        return (
          <Pressable
            key={o.ride_type}
            onPress={() => setRideType(o.ride_type)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={[styles.option, selected && styles.optionSelected]}
          >
            <RideTypeIcon type={o} color={selected ? colors.brand : colors.text} />
            <View style={{ flex: 1 }}>
              <View style={styles.titleRow}>
                <Text style={[styles.optTitle, selected && { color: colors.white }]}>{o.display_name}</Text>
                {o.is_electric ? <Text style={styles.electric}>⚡ Electric</Text> : null}
                {surge > 1 ? <Text style={styles.busy}>Busy ×{surge.toFixed(1)}</Text> : null}
              </View>
              <Text style={[styles.optSub, selected && { color: colors.ivory }]}>
                {o.description}{o.service === 'ride' || o.service === 'airport' || o.service === 'group' ? ` · ${o.seats === 1 ? '1 passenger' : `${o.seats} seats`}` : ''}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              {discountFor(o.ride_type) > 0 ? (
                <Text style={[styles.was, selected && { color: colors.ivory }]}>{formatMoney(fare, o.currency, market?.currency_decimals)}</Text>
              ) : null}
              <Text style={[styles.price, selected && { color: colors.brand }]}>
                {formatMoney(Math.max(0, fare - discountFor(o.ride_type)), o.currency, market?.currency_decimals)}
              </Text>
            </View>
          </Pressable>
        );
      })}

      <DetailsForm service={svc.service} value={details} onChange={setDetails} airport={airport} seats={selected?.seats ?? 0} />

      {selected?.vehicle_kind === 'motorcycle' && svc.service === 'ride' ? (
        <Notice text="Boda: one passenger, light luggage only. Your rider will give you a helmet — please wear it." />
      ) : null}

      <SectionTitle>Payment</SectionTitle>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        {methods.map((m) => (
          <Pressable
            key={m}
            onPress={() => setPicked(m)}
            accessibilityRole="radio"
            accessibilityState={{ checked: method === m }}
            style={[styles.pay, method === m && styles.paySelected]}
          >
            <Ionicons name={METHOD_LABEL[m].icon} size={22} color={colors.text} />
            <Text style={styles.payText}>{METHOD_LABEL[m].label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[type.small, { marginTop: space.sm }]}>
        {method === 'card' && savedCard.data
          ? `Your ${cardLabel(savedCard.data.brand, savedCard.data.last4)} is charged automatically at the end of the trip.`
          : method === 'cash' && market?.currency === 'KES' && !methods.includes('mpesa')
            ? 'Pay your driver at the end of the trip, in cash or by M-Pesa straight to their phone.'
            : METHOD_LABEL[method].hint}
      </Text>

      <View style={{ height: space.lg }} />
      {applied ? (
        <View style={styles.promoRow}>
          <Notice tone="success" text={`Promo ${applied.code} applied${applied.description ? `: ${applied.description}` : ''}.`} />
          <Button title="Remove" variant="ghost" small onPress={() => { promo.reset(); setPromoText(''); }} />
        </View>
      ) : promoOpen ? (
        <View style={styles.promoRow}>
          <View style={{ flex: 1 }}>
            <Input label="Promo code" value={promoText} onChangeText={(x) => setPromoText(x.toUpperCase())} autoCapitalize="characters" placeholder="e.g. WELCOME" />
          </View>
          <Button title="Apply" variant="dark" small onPress={() => promo.mutate(promoText.trim())} loading={promo.isPending} disabled={promoText.trim().length < 3} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {reward ? (
            <Button title={`Use my reward (${reward.percent_off}% off)`} variant="dark" small onPress={() => promo.mutate(reward.code)} loading={promo.isPending} />
          ) : null}
          <Button title="Have a promo code?" variant="ghost" small onPress={() => setPromoOpen(true)} style={{ alignSelf: 'flex-start' }} />
        </View>
      )}
      <ErrorMessage error={promo.error} />
      {!expired ? <Notice text={`This price is held for ${formatCountdown(left)}.`} /> : null}
      <ErrorMessage error={request.error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  electric: { fontFamily: fonts.bold, fontSize: 11, color: colors.success, backgroundColor: colors.successBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  busy: { fontFamily: fonts.bold, fontSize: 11, color: colors.error, backgroundColor: colors.errorBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.lg,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, marginBottom: space.sm,
  },
  optionSelected: { backgroundColor: colors.black, borderColor: colors.black },
  optTitle: { fontFamily: fonts.semibold, fontSize: 17, color: colors.text },
  optSub: { fontFamily: fonts.regular, fontSize: 13, color: colors.secondary, marginTop: 2 },
  price: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  was: { fontFamily: fonts.regular, fontSize: 13, color: colors.secondary, textDecorationLine: 'line-through' },
  promoRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginBottom: space.md },
  pay: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md,
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border,
  },
  paySelected: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.brandBg },
  payText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
});
