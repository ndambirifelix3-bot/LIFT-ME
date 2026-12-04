import { useMutation, useQuery } from '@tanstack/react-query';
import { Controller, useForm, useWatch } from 'react-hook-form';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Chip, ErrorMessage, Input, ListItem, Notice, Pill, SectionTitle, toneForStatus } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMarket, useMyMarket } from '@/features/markets';
import { formatDateTime } from '@/lib/format';
import { formatPhoneForDisplay } from '@/lib/phone';
import { fail, formRules, text } from '@/lib/formRules';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';

const CATEGORIES = [
  { key: 'safety', label: 'Safety' },
  { key: 'payment', label: 'Payment' },
  { key: 'driver', label: 'Driver' },
  { key: 'passenger', label: 'Passenger' },
  { key: 'lost_item', label: 'Lost item' },
  { key: 'app', label: 'App problem' },
  { key: 'other', label: 'Other' },
] as const;

type Category = (typeof CATEGORIES)[number]['key'];
type ReportForm = { category: Category; message: string };
const rules = formRules<ReportForm>({
  category: (v) => CATEGORIES.find((c) => c.key === v)?.key ?? fail('Pick a category'),
  message: (v) => text(v, 5, 2000, 'Please describe what happened'),
});

/** Emergency numbers + "report a problem" form, shared by passengers and drivers. */
export function HelpContent({ rideId }: { rideId?: string }) {
  const { session } = useAuth();
  const myMarket = useMyMarket();
  // On a trip, use the trip's market (a visitor from Kenya riding in the US needs 911, not 999).
  const rideMarketCode = useQuery({
    queryKey: ['ride-market', rideId],
    enabled: !!rideId,
    queryFn: async () => {
      const { data, error } = await supabase.from('rides').select('market_code').eq('id', rideId!).maybeSingle();
      if (error) throw error;
      return data?.market_code ?? null;
    },
  }).data;
  const rideMarket = useMarket(rideMarketCode);
  const market = rideMarket ?? myMarket;
  const { control, handleSubmit, formState, reset, setValue } = useForm<ReportForm>({
    resolver: rules,
    defaultValues: { category: 'safety', message: '' },
  });

  const reports = useQuery({
    queryKey: ['my-reports', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.from('support_reports').select('*').order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      return data;
    },
  });

  const send = useMutation({
    mutationFn: async (v: ReportForm) => {
      const { error } = await supabase.from('support_reports').insert({
        user_id: session!.user.id, ride_id: rideId ?? null, category: v.category, message: v.message,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      reset();
      reports.refetch();
    },
  });

  const listed = Array.isArray(market?.emergency_numbers) ? (market.emergency_numbers as unknown[]).map(String) : [];
  const numbers = listed.length ? listed : ['112']; // 112 works on most mobile networks worldwide
  const supportPhone = market?.support_phone;
  const whatsapp = market?.support_whatsapp;
  const email = market?.support_email;
  const category = useWatch({ control, name: 'category' });

  return (
    <>
      <Card style={{ backgroundColor: colors.errorBg, borderColor: colors.errorBg }}>
        <Text style={[type.h3, { color: colors.error }]}>In danger? Call emergency services now.</Text>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
          {numbers.map((n) => (
            <Button key={n} title={`Call ${n}`} variant="danger" style={{ flex: 1, backgroundColor: colors.white }} onPress={() => Linking.openURL(`tel:${n}`)} />
          ))}
        </View>
      </Card>

      {supportPhone || whatsapp || email ? (
        <>
          <SectionTitle>Contact Lift Me</SectionTitle>
          <Card>
            <Text style={[type.small, { marginBottom: space.md }]}>
              Trouble with a booking, a payment or a lost item? Reach our support team.
            </Text>
            <View style={styles.contactRow}>
              {supportPhone ? (
                <ContactButton icon="call" label="Call" color={colors.onBrand} bg={colors.brand} onPress={() => Linking.openURL(`tel:${supportPhone}`)} />
              ) : null}
              {whatsapp ? (
                <ContactButton
                  icon="logo-whatsapp" label="WhatsApp" color="#101010" bg="#25D366"
                  onPress={() => Linking.openURL(`https://wa.me/${whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent('Hello Lift Me support, ')}`)}
                />
              ) : null}
              {email ? (
                <ContactButton icon="mail" label="Email" color="#FFFFFF" bg="#1F5FD1" onPress={() => Linking.openURL(`mailto:${email}?subject=${encodeURIComponent('Lift Me help')}`)} />
              ) : null}
            </View>
            {supportPhone ? <Text style={styles.contactLine}>Phone: {formatPhoneForDisplay(supportPhone)}</Text> : null}
            {whatsapp ? <Text style={styles.contactLine}>WhatsApp: {formatPhoneForDisplay(whatsapp)}</Text> : null}
            {email ? <Text style={styles.contactLine}>Email: {email}</Text> : null}
          </Card>
        </>
      ) : null}

      <SectionTitle>Report a problem</SectionTitle>
      {rideId ? <Notice text="This report will be linked to your trip." /> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
        {CATEGORIES.map((c) => (
          <Chip key={c.key} label={c.label} selected={category === c.key} onPress={() => setValue('category', c.key)} />
        ))}
      </View>
      <Controller
        control={control}
        name="message"
        render={({ field }) => (
          <Input label="What happened?" multiline value={field.value} onChangeText={field.onChange} error={formState.errors.message?.message} maxLength={2000} />
        )}
      />
      <ErrorMessage error={send.error} />
      {send.isSuccess ? <Notice tone="success" text="Thanks — our team will look into it and contact you." /> : null}
      <Button title="Send report" variant="dark" onPress={handleSubmit((v) => send.mutate(v))} loading={send.isPending} />

      {reports.data?.length ? <SectionTitle>Your reports</SectionTitle> : null}
      {reports.data?.map((r) => (
        <ListItem
          key={r.id}
          title={r.message}
          subtitle={`${formatDateTime(r.created_at)}${r.admin_note ? ` · Reply: ${r.admin_note}` : ''}`}
          right={<Pill text={r.status} tone={toneForStatus(r.status)} />}
        />
      ))}
    </>
  );
}

function ContactButton({ icon, label, color, bg, onPress }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; color: string; bg: string; onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.contactBtn, { backgroundColor: bg }, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={20} color={color} />
      <Text style={[styles.contactText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md },
  contactBtn: { flexGrow: 1, flexBasis: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, borderRadius: radius.md, paddingHorizontal: space.sm },
  contactText: { fontFamily: fonts.semibold, fontSize: 14 },
  contactLine: { fontFamily: fonts.regular, fontSize: 14, color: colors.text, marginTop: 2 },
});
