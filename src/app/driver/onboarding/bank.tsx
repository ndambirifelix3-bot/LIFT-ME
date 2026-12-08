import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Chip, ErrorMessage, Header, Input, Loading, Notice, Screen } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { useMyDriver } from '@/features/driver/hooks';
import { COMMON_BANKS, maskAccount, usePayoutDetails } from '@/features/driver/payout';
import { goBack } from '@/lib/nav';
import { supabase } from '@/lib/supabase';
import { space, type } from '@/theme';

/**
 * Driver: bank details for payouts. Typed, never a photo of a bank card (the back of a card shows its
 * security code, which nobody may keep). Changing them after approval is checked by Lift Me first.
 */
export default function BankDetails() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const me = useMyDriver(uid);
  const saved = usePayoutDetails(uid);
  if (me.isLoading || saved.isLoading) return <Loading />;
  return <BankForm us={me.data?.country === 'us'} saved={saved.data ?? null} />;
}

function BankForm({ us, saved }: { us: boolean; saved: ReturnType<typeof usePayoutDetails>['data'] }) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const [f, setF] = useState(() => ({
    bank_name: saved?.bank_name ?? '',
    account_name: saved?.account_name ?? profile?.full_name ?? '',
    account_number: '',
    account_number_confirm: '',
    branch: saved?.branch ?? '',
    routing_number: saved?.routing_number ?? '',
    mpesa_number: saved?.mpesa_number ?? (!us ? profile?.phone ?? '' : ''),
  }));
  const [editing, setEditing] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      if (f.account_number.replace(/[\s-]/g, '') !== f.account_number_confirm.replace(/[\s-]/g, '')) {
        throw new Error('The two account numbers don’t match.');
      }
      const { error } = await supabase.rpc('save_payout_details', {
        p_bank_name: f.bank_name,
        p_account_name: f.account_name,
        p_account_number: f.account_number,
        p_branch: f.branch || undefined,
        p_routing_number: us ? f.routing_number : undefined,
        p_mpesa_number: !us && f.mpesa_number ? f.mpesa_number : undefined,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payout-details'] });
      await qc.invalidateQueries({ queryKey: ['my-driver'] });
      goBack('/driver/onboarding');
    },
  });

  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const showForm = !saved || editing;

  return (
    <Screen footer={showForm ? <Button title="Save bank details" onPress={() => save.mutate()} loading={save.isPending} /> : undefined}>
      <Header title="Bank details" subtitle="Where Lift Me sends your earnings" back />
      {saved && !editing ? (
        <>
          <Notice tone={saved.needs_review ? 'brand' : 'success'} text={saved.needs_review ? 'Changed — Lift Me will check the new details before the next payout.' : 'Saved.'} />
          <Text style={type.body}>{saved.bank_name}{saved.branch ? ` · ${saved.branch}` : ''}</Text>
          <Text style={type.body}>{saved.account_name} · {maskAccount(saved.account_number)}</Text>
          {saved.mpesa_number ? <Text style={type.body}>M-Pesa: {saved.mpesa_number}</Text> : null}
          <Button title="Change bank details" variant="outline" onPress={() => setEditing(true)} style={{ marginTop: space.lg }} />
        </>
      ) : (
        <>
          <Text style={[type.label, { marginBottom: space.sm }]}>Your bank</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.md }}>
            {COMMON_BANKS[us ? 'us' : 'ke'].map((b) => (
              <Chip key={b} label={b} selected={f.bank_name === b} onPress={() => set('bank_name')(b)} />
            ))}
          </View>
          <Input label="Bank name (tap one above, or type another)" value={f.bank_name} onChangeText={set('bank_name')} maxLength={80} />
          {!us ? <Input label="Branch (optional)" value={f.branch} onChangeText={set('branch')} maxLength={80} /> : null}
          <Input label="Account holder’s name (as on your ID)" value={f.account_name} onChangeText={set('account_name')} maxLength={100} autoCapitalize="words" />
          {us ? (
            <Input label="Routing number (9 digits)" value={f.routing_number} onChangeText={(v) => set('routing_number')(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={9} />
          ) : null}
          <Input label="Account number" value={f.account_number} onChangeText={set('account_number')} keyboardType="number-pad" maxLength={24} autoComplete="off" />
          <Input label="Account number again" value={f.account_number_confirm} onChangeText={set('account_number_confirm')} keyboardType="number-pad" maxLength={24} autoComplete="off" />
          {!us ? <Input label="M-Pesa number (optional)" value={f.mpesa_number} onChangeText={set('mpesa_number')} keyboardType="phone-pad" maxLength={16} placeholder="e.g. 0712 345 678" /> : null}
          <Text style={[type.small, { marginBottom: space.md }]}>
            The account must be in your own name. We never ask for card photos, card numbers or PINs — don’t send them to anyone.
          </Text>
          <ErrorMessage error={save.error} />
        </>
      )}
    </Screen>
  );
}
