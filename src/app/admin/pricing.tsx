import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorMessage, Input, Loading, Notice, SectionTitle } from '@/components';
import { AdminPage } from '@/features/admin/AdminPage';
import { AdminMarketSwitcher, useAdminMarket } from '@/features/admin/market';
import type { Market } from '@/features/markets';
import { formatMoney, fromMoneyInput, toMoneyInput } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';
import { space, switchColors, type } from '@/theme';

type RideType = Tables<'pricing'>;
type Price = Tables<'market_prices'>;
const PRICE_FIELDS = ['base_fare', 'per_distance', 'per_minute', 'minimum_fare'] as const;
type PriceField = (typeof PRICE_FIELDS)[number];

function invalidateMarkets(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['markets'] });
  qc.invalidateQueries({ queryKey: ['admin-prices'] });
  qc.invalidateQueries({ queryKey: ['admin-overview'] });
}

/** One ride type's prices in one market. Amounts are typed like money (e.g. 2.50 for $2.50) and stored in the smallest unit. */
function PriceCard({ market, rideType, price }: { market: Market; rideType: RideType; price?: Price }) {
  const qc = useQueryClient();
  const d = market.currency_decimals;
  const unit = market.distance_unit === 'mi' ? 'mile' : 'km';
  const [values, setValues] = useState<Record<PriceField, string>>(() =>
    Object.fromEntries(PRICE_FIELDS.map((f) => [f, price ? toMoneyInput(price[f], d) : ''])) as Record<PriceField, string>,
  );
  const [name, setName] = useState({ display_name: rideType.display_name, description: rideType.description });
  const [commission, setCommission] = useState(price?.commission_percent == null ? '' : String(price.commission_percent));
  const commissionValue = commission.trim() === '' ? null : /^\d{1,3}$/.test(commission.trim()) && +commission <= 100 ? +commission : NaN;
  const parsed = Object.fromEntries(PRICE_FIELDS.map((f) => [f, fromMoneyInput(values[f], d)])) as Record<PriceField, number | null>;
  const invalid = PRICE_FIELDS.filter((f) => parsed[f] === null);

  const save = useMutation({
    mutationFn: async () => {
      if (invalid.length) throw new Error(d ? `Enter amounts like 2.50 (up to ${d} decimals).` : 'Enter whole amounts (no decimals).');
      if (Number.isNaN(commissionValue)) throw new Error('Commission: a whole number from 0 to 100, or leave it empty.');
      const amounts = { ...(parsed as Record<PriceField, number>), commission_percent: commissionValue };
      const { error } = price
        ? await supabase.from('market_prices').update(amounts).eq('market_code', market.code).eq('ride_type', rideType.ride_type)
        : await supabase.from('market_prices').insert({ market_code: market.code, ride_type: rideType.ride_type, ...amounts });
      if (error) throw error;
      if (name.display_name !== rideType.display_name || name.description !== rideType.description) {
        const r = await supabase.from('pricing').update(name).eq('ride_type', rideType.ride_type);
        if (r.error) throw r.error;
        qc.invalidateQueries({ queryKey: ['admin-ride-types'] });
      }
    },
    onSuccess: () => invalidateMarkets(qc),
  });
  const active = useMutation({
    mutationFn: async (is_active: boolean) => {
      const { error } = await supabase.from('market_prices').update({ is_active }).eq('market_code', market.code).eq('ride_type', rideType.ride_type);
      if (error) throw error;
    },
    onSuccess: () => invalidateMarkets(qc),
  });

  // Preview only — the real fare is always calculated by the database.
  const exampleDistance = market.distance_unit === 'mi' ? 6 : 10;
  const n = (f: PriceField) => parsed[f] ?? 0;
  const example = Math.max(n('minimum_fare'), Math.round(n('base_fare') + n('per_distance') * exampleDistance + n('per_minute') * 25));
  const label = (text: string) => `${text} (${market.currency})`;
  const field = (f: PriceField, text: string) => (
    <View key={f} style={{ flexGrow: 1, flexBasis: 160 }}>
      <Input
        label={label(text)}
        value={values[f]}
        onChangeText={(x) => setValues((v) => ({ ...v, [f]: x }))}
        keyboardType={d ? 'decimal-pad' : 'number-pad'}
        placeholder={d ? '0.00' : '0'}
        error={values[f] !== '' && parsed[f] === null ? 'Not a valid amount' : undefined}
      />
    </View>
  );

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.md }}>
        <Text style={type.h2}>{rideType.display_name} <Text style={type.small}>({rideType.ride_type})</Text></Text>
        {price ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Text style={type.small}>{price.is_active ? `Offered in ${market.name}` : 'Hidden'}</Text>
            <Switch value={price.is_active} onValueChange={(x) => active.mutate(x)} {...switchColors} />
          </View>
        ) : (
          <Text style={type.small}>Not offered in {market.name} yet</Text>
        )}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Name shown to passengers (all markets)" value={name.display_name} onChangeText={(x) => setName((v) => ({ ...v, display_name: x }))} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Short description (all markets)" value={name.description} onChangeText={(x) => setName((v) => ({ ...v, description: x }))} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {field('base_fare', 'Base fare')}
        {field('per_distance', `Per ${unit}`)}
        {field('per_minute', 'Per minute')}
        {field('minimum_fare', 'Minimum fare')}
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input
            label="Commission %"
            value={commission}
            onChangeText={setCommission}
            keyboardType="number-pad"
            placeholder={`${market.commission_percent} (country)`}
            error={Number.isNaN(commissionValue) ? 'Whole number 0–100' : undefined}
          />
        </View>
      </View>
      {!invalid.length ? (
        <Text style={[type.small, { marginBottom: space.md }]}>
          Example: a {exampleDistance} {market.distance_unit}, 25 minute trip would cost {formatMoney(example, market.currency, d)}.
        </Text>
      ) : null}
      <ErrorMessage error={save.error ?? active.error} />
      {save.isSuccess ? <Notice tone="success" text="Saved. New quotes use these prices straight away." /> : null}
      <Button
        title={price ? 'Save prices' : `Offer ${rideType.display_name} in ${market.name}`}
        variant="dark"
        onPress={() => save.mutate()}
        loading={save.isPending}
        style={{ alignSelf: 'flex-start' }}
      />
    </Card>
  );
}

const PAYMENT_LABELS: Record<Market['payment_methods'][number], string> = { mpesa: 'M-Pesa', cash: 'Cash', card: 'Card (Stripe)' };

/** Things that differ per market: commission, payment methods, emergency/support numbers, placeholder flag. */
function MarketSettingsCard({ market }: { market: Market }) {
  const qc = useQueryClient();
  const [commission, setCommission] = useState(String(market.commission_percent));
  const [methods, setMethods] = useState<Market['payment_methods']>(market.payment_methods);
  const [emergency, setEmergency] = useState((Array.isArray(market.emergency_numbers) ? market.emergency_numbers : []).join(', '));
  const [support, setSupport] = useState(market.support_phone);
  const [whatsapp, setWhatsapp] = useState(market.support_whatsapp);
  const [supportEmail, setSupportEmail] = useState(market.support_email);
  const [paybill, setPaybill] = useState(market.mpesa_paybill);
  const [placeholder, setPlaceholder] = useState(market.prices_are_placeholder);
  const [ridePin, setRidePin] = useState(market.ride_pin_required);
  const [tips, setTips] = useState((market.tip_presets ?? []).map((t) => toMoneyInput(t, market.currency_decimals)).join(', '));
  const [surgeOn, setSurgeOn] = useState(market.surge_enabled);
  const [surgeMax, setSurgeMax] = useState(String(market.surge_max));
  const [surgeMin, setSurgeMin] = useState(String(market.surge_min_demand));
  const [deliveryCode, setDeliveryCode] = useState(market.delivery_code_required);
  const [freeDays, setFreeDays] = useState(String(market.new_driver_free_days));
  const [freeTrips, setFreeTrips] = useState(String(market.new_driver_free_trips));
  const [cancelFee, setCancelFee] = useState(toMoneyInput(market.cancellation_fee, market.currency_decimals));
  const [freeCancelMin, setFreeCancelMin] = useState(String(Math.round(market.cancellation_free_seconds / 60)));
  const [noShowMin, setNoShowMin] = useState(String(Math.round(market.no_show_wait_seconds / 60)));
  const [friendPct, setFriendPct] = useState(String(market.referral_friend_percent));
  const [friendMax, setFriendMax] = useState(market.referral_friend_max ? toMoneyInput(market.referral_friend_max, market.currency_decimals) : '');
  const [rewardPct, setRewardPct] = useState(String(market.referral_reward_percent));
  const [rewardMax, setRewardMax] = useState(market.referral_reward_max ? toMoneyInput(market.referral_reward_max, market.currency_decimals) : '');
  // M-Pesa only takes Kenyan shillings.
  const available = (Object.keys(PAYMENT_LABELS) as Market['payment_methods']).filter((m) => m !== 'mpesa' || market.currency === 'KES');

  const save = useMutation({
    mutationFn: async () => {
      if (!/^\d{1,3}$/.test(commission) || +commission > 100) throw new Error('Commission: enter a whole number from 0 to 100.');
      if (!methods.length) throw new Error('Pick at least one payment method.');
      if (!/^\d{1,3}$/.test(freeDays) || +freeDays > 365) throw new Error('Launch offer days: a whole number from 0 to 365.');
      if (!/^\d{1,5}$/.test(freeTrips) || +freeTrips > 10000) throw new Error('Launch offer trips: a whole number from 0 to 10000.');
      const fee = cancelFee.trim() === '' ? 0 : fromMoneyInput(cancelFee, market.currency_decimals);
      if (fee === null) throw new Error('Cancellation fee: enter an amount (0 = no fee).');
      if (!/^\d{1,2}$/.test(freeCancelMin) || +freeCancelMin > 60) throw new Error('Free cancelling: minutes from 0 to 60.');
      if (!/^\d{1,2}$/.test(noShowMin) || +noShowMin < 1 || +noShowMin > 60) throw new Error('No-show wait: minutes from 1 to 60.');
      for (const [label, v] of [['Friend discount', friendPct], ['Inviter reward', rewardPct]] as const) {
        if (!/^\d{1,3}$/.test(v) || +v > 100) throw new Error(`${label}: a whole number from 0 to 100 (%).`);
      }
      const fMax = friendMax.trim() === '' ? null : fromMoneyInput(friendMax, market.currency_decimals);
      const rMax = rewardMax.trim() === '' ? null : fromMoneyInput(rewardMax, market.currency_decimals);
      if ((friendMax.trim() && !fMax) || (rewardMax.trim() && !rMax)) throw new Error('Invite limits: enter an amount, or leave empty for no limit.');
      if (whatsapp.trim() && !/^\+[1-9]\d{7,14}$/.test(whatsapp.trim())) throw new Error('WhatsApp: the full number with + and country code, e.g. +254748158751.');
      if (supportEmail.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(supportEmail.trim())) throw new Error('Support email: enter a valid email address.');
      if (paybill.trim() && !/^\d{5,7}$/.test(paybill.trim())) throw new Error('Paybill: the business number only, 5 to 7 digits (or leave empty).');
      if (!/^\d(\.\d)?$/.test(surgeMax.trim()) || +surgeMax < 1 || +surgeMax > 3) throw new Error('Busy-time cap: a number from 1.0 to 3.0, e.g. 1.6.');
      if (!/^\d{1,3}$/.test(surgeMin.trim()) || +surgeMin < 1 || +surgeMin > 100) throw new Error('Busy-time start: a whole number of people from 1 to 100.');
      const tipAmounts = tips.split(',').map((x) => x.trim()).filter(Boolean).map((x) => fromMoneyInput(x, market.currency_decimals));
      if (tipAmounts.length > 4 || tipAmounts.some((x) => !x || x <= 0)) throw new Error('Tip amounts: up to 4 amounts separated by commas (empty = tipping off).');
      const numbers = emergency.split(',').map((s) => s.trim()).filter(Boolean);
      if (numbers.some((x) => !/^[0-9+]{2,15}$/.test(x))) throw new Error('Emergency numbers: digits only, separated by commas.');
      const { error } = await supabase.from('markets').update({
        commission_percent: +commission,
        payment_methods: methods,
        emergency_numbers: numbers,
        support_phone: support.trim(),
        support_whatsapp: whatsapp.trim(),
        support_email: supportEmail.trim().toLowerCase(),
        mpesa_paybill: paybill.trim(),
        prices_are_placeholder: placeholder,
        ride_pin_required: ridePin,
        tip_presets: [...new Set(tipAmounts as number[])].sort((a, b) => a - b),
        surge_enabled: surgeOn,
        surge_max: +surgeMax,
        surge_min_demand: +surgeMin,
        delivery_code_required: deliveryCode,
        new_driver_free_days: +freeDays,
        new_driver_free_trips: +freeTrips,
        cancellation_fee: fee,
        cancellation_free_seconds: +freeCancelMin * 60,
        no_show_wait_seconds: +noShowMin * 60,
        referral_friend_percent: +friendPct,
        referral_friend_max: fMax,
        referral_reward_percent: +rewardPct,
        referral_reward_max: rMax,
      }).eq('code', market.code);
      if (error) throw error;
    },
    onSuccess: () => invalidateMarkets(qc),
  });

  return (
    <Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Commission % per completed ride (unless a ride type sets its own)" value={commission} onChangeText={setCommission} keyboardType="number-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Emergency numbers (comma separated)" value={emergency} onChangeText={setEmergency} keyboardType="phone-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Support phone (shown on Help page)" value={support} onChangeText={setSupport} keyboardType="phone-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Support WhatsApp (+ country code)" value={whatsapp} onChangeText={setWhatsapp} keyboardType="phone-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="Support email" value={supportEmail} onChangeText={setSupportEmail} keyboardType="email-address" autoCapitalize="none" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label={`Quick tip amounts for riders, ${market.currency} (comma separated; empty = no tips)`} value={tips} onChangeText={setTips} keyboardType="decimal-pad" />
        </View>
        {market.currency === 'KES' ? (
          <View style={{ flexGrow: 1, flexBasis: 200 }}>
            <Input label="M-Pesa Paybill for drivers, e.g. 247247 for Equity (empty = hidden)" value={paybill} onChangeText={setPaybill} keyboardType="number-pad" />
          </View>
        ) : null}
      </View>
      <Text style={[type.label, { marginBottom: space.sm }]}>Launch offer for new drivers: no commission</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="For their first … days (0 = off)" value={freeDays} onChangeText={setFreeDays} keyboardType="number-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Input label="For their first … trips (0 = off)" value={freeTrips} onChangeText={setFreeTrips} keyboardType="number-pad" />
        </View>
      </View>
      <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.lg }]}>
        Counts from the day a driver is first approved. With both set, the offer ends at whichever comes first.
      </Text>
      <Text style={[type.label, { marginBottom: space.sm }]}>Cancellation fee</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label={`Fee (${market.currency}, 0 = no fee)`} value={cancelFee} onChangeText={setCancelFee} keyboardType={market.currency_decimals ? 'decimal-pad' : 'number-pad'} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label="Free to cancel for (minutes after a driver accepts)" value={freeCancelMin} onChangeText={setFreeCancelMin} keyboardType="number-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label="Driver can report a no-show after (minutes waiting)" value={noShowMin} onChangeText={setNoShowMin} keyboardType="number-pad" />
        </View>
      </View>
      <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.lg }]}>
        Charged by card or M-Pesa when a passenger cancels late (or after the driver arrived), or doesn’t show up. The driver gets it minus commission.
      </Text>
      <Text style={[type.label, { marginBottom: space.sm }]}>Invite friends (0% = off)</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label="Friend's first ride: % off" value={friendPct} onChangeText={setFriendPct} keyboardType="number-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label={`…up to (${market.currency}, empty = no limit)`} value={friendMax} onChangeText={setFriendMax} keyboardType={market.currency_decimals ? 'decimal-pad' : 'number-pad'} />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label="Inviter's reward: % off next ride" value={rewardPct} onChangeText={setRewardPct} keyboardType="number-pad" />
        </View>
        <View style={{ flexGrow: 1, flexBasis: 160 }}>
          <Input label={`…up to (${market.currency}, empty = no limit)`} value={rewardMax} onChangeText={setRewardMax} keyboardType={market.currency_decimals ? 'decimal-pad' : 'number-pad'} />
        </View>
      </View>
      <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.lg }]}>
        Every rider has a personal code (Account → Invite friends). The reward is given when the friend finishes their first ride. Lift Me pays both discounts.
      </Text>
      <Text style={[type.label, { marginBottom: space.sm }]}>Payment methods passengers can choose</Text>
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.lg }}>
        {available.map((m) => (
          <Chip
            key={m}
            label={PAYMENT_LABELS[m]}
            selected={methods.includes(m)}
            onPress={() => setMethods((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]))}
          />
        ))}
      </View>
      <Text style={[type.label, { marginBottom: space.sm }]}>Safety codes</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <Switch value={ridePin} onValueChange={setRidePin} {...switchColors} />
        <Text style={[type.body, { flexShrink: 1 }]}>Ride PIN: the driver enters the passenger’s 4-digit PIN to start the trip</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.lg }}>
        <Switch value={deliveryCode} onValueChange={setDeliveryCode} {...switchColors} />
        <Text style={[type.body, { flexShrink: 1 }]}>Delivery code: the driver enters the receiver’s code to finish a delivery</Text>
      </View>
      <Text style={[type.label, { marginBottom: space.sm }]}>Busy-time pricing</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
        <Switch value={surgeOn} onValueChange={setSurgeOn} {...switchColors} />
        <Text style={[type.body, { flexShrink: 1 }]}>
          Raise prices a little when many people nearby ask for rides and few drivers are free (rides now only; never towing, group hire or booked-for-later rides)
        </Text>
      </View>
      {surgeOn ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <View style={{ flexGrow: 1, flexBasis: 200 }}>
            <Input label="Highest multiplier (1.6 = at most 60% more)" value={surgeMax} onChangeText={setSurgeMax} keyboardType="decimal-pad" />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 200 }}>
            <Input label="Start only when at least … people nearby are asking" value={surgeMin} onChangeText={setSurgeMin} keyboardType="number-pad" />
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.lg }}>
        <Switch value={placeholder} onValueChange={setPlaceholder} {...switchColors} />
        <Text style={type.body}>Prices in {market.name} are still placeholders</Text>
      </View>
      <ErrorMessage error={save.error} />
      {save.isSuccess ? <Notice tone="success" text={`${market.name} settings saved.`} /> : null}
      <Button title={`Save ${market.name} settings`} variant="dark" onPress={() => save.mutate()} loading={save.isPending} style={{ alignSelf: 'flex-start' }} />
    </Card>
  );
}

const PLATFORM: { key: string; label: string }[] = [
  { key: 'match_radius_km', label: 'Match radius (km)' },
  { key: 'search_timeout_seconds', label: 'Search timeout (seconds)' },
  { key: 'quote_valid_minutes', label: 'Quote valid for (minutes)' },
  { key: 'location_interval_seconds', label: 'Driver location every (seconds)' },
  { key: 'location_fresh_seconds', label: 'Driver counts as online if seen within (seconds)' },
];

/** Settings shared by every market. */
function PlatformSettingsCard({ rows }: { rows: Tables<'settings'>[] }) {
  const qc = useQueryClient();
  const initial = Object.fromEntries(rows.map((r) => [r.key, String(r.value ?? '')]));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const save = useMutation({
    mutationFn: async () => {
      for (const s of PLATFORM) {
        const raw = values[s.key] ?? '';
        if (raw === initial[s.key]) continue;
        if (!/^\d{1,6}$/.test(raw)) throw new Error(`${s.label}: enter a whole number`);
        const { error } = await supabase.from('settings').update({ value: Number(raw) }).eq('key', s.key);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-settings'] });
      qc.invalidateQueries({ queryKey: ['settings'] });
    },
  });
  return (
    <Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {PLATFORM.map((s) => (
          <View key={s.key} style={{ flexGrow: 1, flexBasis: 240 }}>
            <Input label={s.label} value={values[s.key] ?? ''} keyboardType="number-pad" onChangeText={(x) => setValues((v) => ({ ...v, [s.key]: x }))} />
          </View>
        ))}
      </View>
      <ErrorMessage error={save.error} />
      {save.isSuccess ? <Notice tone="success" text="Settings saved." /> : null}
      <Button title="Save platform settings" variant="dark" onPress={() => save.mutate()} loading={save.isPending} style={{ alignSelf: 'flex-start' }} />
    </Card>
  );
}

export default function AdminPricing() {
  const market = useAdminMarket();
  const rideTypes = useQuery({
    queryKey: ['admin-ride-types'],
    queryFn: async () => {
      const { data, error } = await supabase.from('pricing').select('*').order('sort_order');
      if (error) throw error;
      return data;
    },
  });
  const prices = useQuery({
    queryKey: ['admin-prices', market?.code],
    enabled: !!market,
    queryFn: async () => {
      const { data, error } = await supabase.from('market_prices').select('*').eq('market_code', market!.code);
      if (error) throw error;
      return data;
    },
  });
  const settings = useQuery({
    queryKey: ['admin-settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('settings').select('*').order('key');
      if (error) throw error;
      return data;
    },
  });

  return (
    <AdminPage
      title={market ? `Pricing · ${market.name}` : 'Pricing & settings'}
      subtitle={market ? `Amounts in ${market.currency}, distances in ${market.distance_unit}. Every change is saved in the audit log.` : undefined}
    >
      <AdminMarketSwitcher />
      {rideTypes.isLoading || prices.isLoading || settings.isLoading ? <Loading /> : null}
      <ErrorMessage error={rideTypes.error ?? prices.error ?? settings.error} />
      {market?.prices_are_placeholder ? (
        <Notice tone="error" text={`These are PLACEHOLDER prices for ${market.name}. Enter your real prices, then switch off "Prices are still placeholders" below.`} />
      ) : null}
      {market && prices.data
        ? rideTypes.data
            // Ride types limited to some countries (bodas: Kenya only) are hidden elsewhere.
            ?.filter((t) => !t.countries || t.countries.includes(market.country_iso))
            .map((t) => {
            const price = prices.data.find((p) => p.ride_type === t.ride_type);
            return <PriceCard key={`${market.code}-${t.ride_type}-${price?.updated_at ?? 'new'}`} market={market} rideType={t} price={price} />;
          })
        : null}
      {market ? (
        <>
          <SectionTitle>{`${market.name} settings`}</SectionTitle>
          <MarketSettingsCard key={`${market.code}-${market.updated_at}`} market={market} />
          {market.currency === 'KES' ? <PaybillAccountCard key={`acct-${market.code}`} market={market} /> : null}
        </>
      ) : null}
      <SectionTitle>Platform settings (all markets)</SectionTitle>
      {settings.data ? <PlatformSettingsCard key={settings.dataUpdatedAt} rows={settings.data} /> : null}
      <Button title="Markets & service areas" variant="outline" small onPress={() => router.push('/admin/markets')} style={{ alignSelf: 'flex-start', marginTop: space.md }} />
    </AdminPage>
  );
}

/**
 * Private: the bank account drivers pay into through the Paybill (e.g. Equity 247247 → this account number).
 * Set = drivers type their M-Pesa code after paying and you confirm it under Paybill payments.
 * Empty = the account number is each driver's phone (for Lift Me's own Paybill, matched automatically).
 * Kept in an admin-only table, never in the public market settings.
 */
function PaybillAccountCard({ market }: { market: Market }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['payment-account', market.code],
    queryFn: async () => {
      const { data, error } = await supabase.from('market_payment_accounts').select('paybill_account').eq('market_code', market.code).maybeSingle();
      if (error) throw error;
      return data?.paybill_account ?? '';
    },
  });
  const [value, setValue] = useState<string | null>(null);
  const shown = value ?? q.data ?? '';
  const save = useMutation({
    mutationFn: async () => {
      const v = shown.replace(/\s/g, '');
      if (v && !/^[A-Za-z0-9]{4,20}$/.test(v)) throw new Error('Account number: letters and numbers only, 4 to 20 (or leave empty).');
      const { error } = await supabase.from('market_payment_accounts').upsert({ market_code: market.code, paybill_account: v });
      if (error) throw error;
    },
    onSuccess: () => { setValue(null); qc.invalidateQueries({ queryKey: ['payment-account', market.code] }); },
  });
  return (
    <Card>
      <Text style={[type.label, { marginBottom: space.sm }]}>Bank account for the Paybill (private)</Text>
      <Text style={[type.small, { marginBottom: space.md }]}>
        If drivers pay into your bank through its Paybill (Equity: 247247), type your bank account number here. Drivers then see it as the
        account number, type their M-Pesa code after paying, and you confirm each payment under Paybill payments. Leave empty when Lift Me has
        its own Paybill (then the account number is the driver&apos;s phone and payments clear by themselves). Only admins can see this.
      </Text>
      {q.isLoading ? <Loading /> : null}
      <ErrorMessage error={q.error} />
      <Input label="Bank account number" value={shown} onChangeText={setValue} keyboardType="number-pad" />
      <Button title="Save account number" small onPress={() => save.mutate()} loading={save.isPending} disabled={value === null} />
      {save.isSuccess && value === null ? <Notice tone="success" text="Saved." /> : null}
      <ErrorMessage error={save.error} />
    </Card>
  );
}
