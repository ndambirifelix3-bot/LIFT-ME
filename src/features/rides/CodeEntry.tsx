import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { Button } from '@/components';
import { colors, fonts, radius, space, type } from '@/theme';

type Result = { ok: boolean; reason?: string; attempts_left?: number };

/**
 * Driver: type the 4-digit code the passenger (ride PIN) or receiver (delivery code) tells you, then confirm.
 * `onSubmit` asks the server; a wrong code shows how many tries are left.
 */
export function CodeEntry({ title, hint, button, onSubmit }: {
  title: string; hint: string; button: string; onSubmit: (code: string) => Promise<Result>;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<TextInputInstance>(null);

  const submit = async () => {
    if (code.length !== 4 || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await onSubmit(code);
      if (!r.ok) {
        setCode('');
        setMessage(
          r.reason === 'too_many_attempts'
            ? 'Too many wrong codes. Please contact Lift Me support (Account → Help).'
            : `That code is not right. ${r.attempts_left ?? 0} ${r.attempts_left === 1 ? 'try' : 'tries'} left.`,
        );
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.box}>
      <Text style={type.h3}>{title}</Text>
      <Text style={[type.small, { marginBottom: space.md }]}>{hint}</Text>
      <Pressable onPress={() => input.current?.focus()} style={styles.digits} accessibilityLabel={title}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.digit, code.length === i && styles.digitActive]}>
            <Text style={styles.digitText}>{code[i] ?? ''}</Text>
          </View>
        ))}
        <TextInput
          ref={input}
          value={code}
          onChangeText={(t) => {
            setCode(t.replace(/\D/g, '').slice(0, 4));
            setMessage(null);
          }}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={4}
          style={styles.hidden}
          accessibilityLabel={`${title}, 4 digits`}
          onSubmitEditing={submit}
        />
      </Pressable>
      {message ? <Text style={styles.error}>{message}</Text> : null}
      <Button title={button} onPress={submit} loading={busy} disabled={code.length !== 4} style={{ marginTop: space.md }} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.brand, padding: space.lg, marginBottom: space.sm },
  digits: { flexDirection: 'row', gap: space.sm, justifyContent: 'center' },
  digit: { width: 56, height: 64, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ivory },
  digitActive: { borderColor: colors.black },
  digitText: { fontFamily: fonts.bold, fontSize: 28, color: colors.text },
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.01, fontSize: 16 },
  error: { fontFamily: fonts.medium, fontSize: 14, color: colors.error, marginTop: space.sm, textAlign: 'center' },
});
