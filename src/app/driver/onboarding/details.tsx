import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { Text } from 'react-native';
import { Button, Card, ErrorMessage, Header, Input, Loading, Screen } from '@/components';
import { ContactPhoneForm } from '@/features/auth/ContactDetails';
import { useAuth } from '@/features/auth/AuthProvider';
import { driverHints } from '@/features/driver/countryHints';
import { useMyDriver } from '@/features/driver/hooks';
import { formRules, matching, optionalEmail, text } from '@/lib/formRules';
import { supabase } from '@/lib/supabase';
import { goBack } from '@/lib/nav';
import { space, type } from '@/theme';

type Form = { full_name: string; id_number: string; licence_number: string; email: string };
const rules = formRules<Form>({
  full_name: (v) => text(v, 3, 100, 'Enter your full name as on your ID'),
  // Kenya: National ID (digits). Elsewhere: passport or state/national ID, which can include letters.
  id_number: (v) => matching(v, /^[A-Za-z0-9-]{5,20}$/, 'Enter your ID number (letters and digits only)'),
  licence_number: (v) => text(v, 4, 30, 'Enter your driving licence number'),
  email: (v) => optionalEmail(v, 'Enter a valid email or leave empty'),
});

export default function DriverDetails() {
  const { session, profile, refreshProfile } = useAuth();
  const me = useMyDriver(session?.user.id);
  const qc = useQueryClient();
  const d = me.data?.driver;
  const { control, handleSubmit, formState } = useForm<Form>({
    resolver: rules,
    values: { full_name: profile?.full_name ?? '', id_number: d?.id_number ?? '', licence_number: d?.licence_number ?? '', email: d?.email ?? '' },
  });

  const save = useMutation({
    mutationFn: async (v: Form) => {
      if (!profile?.phone) throw new Error('Add your phone number first (above).');
      const uid = session!.user.id;
      const a = await supabase.from('profiles').update({ full_name: v.full_name }).eq('id', uid);
      if (a.error) throw a.error;
      const b = await supabase.from('drivers').update({ id_number: v.id_number, licence_number: v.licence_number.toUpperCase(), email: v.email || null }).eq('id', uid);
      if (b.error) throw b.error;
    },
    onSuccess: async () => {
      await refreshProfile();
      await qc.invalidateQueries({ queryKey: ['my-driver'] });
      goBack('/driver/onboarding');
    },
  });

  if (me.isLoading) return <Loading />;
  const hints = driverHints(me.data?.country);
  const field = (name: keyof Form, label: string, extra: object = {}) => (
    <Controller
      control={control}
      name={name}
      render={({ field: f }) => <Input label={label} value={f.value} onChangeText={f.onChange} error={formState.errors[name]?.message} {...extra} />}
    />
  );

  return (
    <Screen footer={<Button title="Save" onPress={handleSubmit((v) => save.mutate(v))} loading={save.isPending} />}>
      <Header title="Personal details" back />
      {!profile?.phone ? (
        <Card>
          <Text style={[type.h3, { marginBottom: 4 }]}>Your phone number</Text>
          <Text style={[type.small, { marginBottom: space.md }]}>
            Passengers call you on this during trips. It also tells us which country you drive in.
          </Text>
          <ContactPhoneForm
            onDone={async () => {
              await refreshProfile();
              await qc.invalidateQueries({ queryKey: ['my-driver'] });
            }}
          />
        </Card>
      ) : null}
      {field('full_name', 'Full name (as on your ID)', { autoCapitalize: 'words' })}
      {field('id_number', hints.idLabel, { autoCapitalize: 'characters', maxLength: 20, placeholder: hints.idExample })}
      {field('licence_number', hints.licenceLabel, { autoCapitalize: 'characters', maxLength: 30, placeholder: hints.licenceExample })}
      {field('email', 'Email (optional)', { keyboardType: 'email-address', autoCapitalize: 'none' })}
      <ErrorMessage error={save.error} />
    </Screen>
  );
}
